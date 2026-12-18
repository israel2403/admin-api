import { randomUUID } from 'node:crypto';
import type { SqlDatabase } from './database.js';

export const topics = ['identity.users', 'recording.contributions', 'review.verdicts'];
const types: Record<string, string[]> = {
  'identity.users': ['UserRegistered', 'UserUpdated'],
  'recording.contributions': ['ContributionAnnounced', 'TakeStored', 'ContributionSubmitted', 'ContributionDeleted'],
  'review.verdicts': ['TakeVerdictGiven', 'ReviewClosed', 'CorrectionRequested'],
};
interface Event { eventId: string; type: string; version: number; occurredAt: string; data: Record<string, unknown> }
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
function validId(value: unknown): value is string { return typeof value === 'string' && uuid.test(value); }

export async function acceptEvent(db: SqlDatabase, topic: string, key: string, value: string): Promise<void> {
  const event = JSON.parse(value) as Event;
  if (!types[topic]?.includes(event.type)) return;
  if (event.version !== 1 || !validId(event.eventId)) throw new Error('Unsupported event envelope');
  const d = event.data;
  const id = event.type.startsWith('User') ? d.userId : event.type === 'ContributionAnnounced' ? d.id : d.contributionId;
  if (!validId(id) || id !== key) throw new Error('Invalid event key');
  await db.transaction(async (tx) => {
    const inserted = await tx.query('INSERT INTO admin.processed_events VALUES ($1) ON CONFLICT DO NOTHING RETURNING event_id', [event.eventId]);
    if (!inserted.length) return;
    switch (event.type) {
      case 'UserRegistered':
      case 'UserUpdated':
        await tx.query(`INSERT INTO admin.people VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
          ON CONFLICT (id) DO UPDATE SET full_name=excluded.full_name, roles=excluded.roles, status=excluded.status,
          user_version=excluded.user_version, default_variant=excluded.default_variant, updated_at=excluded.updated_at
          WHERE admin.people.user_version < excluded.user_version`, [id,d.fullName,d.roles,d.status,d.version,d.defaultVariant ?? null,d.createdAt,d.updatedAt]);
        break;
      case 'ContributionAnnounced':
        // Assignment validation locks this person; keep changes to their latest variant serialized.
        await tx.query('SELECT id FROM admin.people WHERE id=$1 FOR UPDATE', [d.contributorId]);
        await tx.query(`INSERT INTO admin.contributions (id,contributor_id,variant_code,category_code,created_at)
          VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`, [id,d.contributorId,d.variantCode,d.categoryCode,d.createdAt]);
        break;
      case 'TakeStored':
        await tx.query('UPDATE admin.contributions SET takes=array_append(takes,$2) WHERE id=$1 AND NOT ($2=ANY(takes))', [id,d.number]);
        break;
      case 'ContributionSubmitted':
        await tx.query('UPDATE admin.contributions SET submitted_at=$2 WHERE id=$1', [id,d.submittedAt]);
        break;
      case 'ContributionDeleted':
        await tx.query('SELECT p.id FROM admin.people p JOIN admin.contributions c ON c.contributor_id=p.id WHERE c.id=$1 FOR UPDATE OF p', [id]);
        await tx.query('UPDATE admin.contributions SET deleted_at=$2 WHERE id=$1', [id,event.occurredAt]);
        break;
      case 'TakeVerdictGiven':
        await tx.query(`INSERT INTO admin.verdicts VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT (contribution_id,take_number) DO UPDATE SET verdict=excluded.verdict,
          specialist_id=excluded.specialist_id,decided_at=excluded.decided_at WHERE admin.verdicts.decided_at <= excluded.decided_at`, [id,d.takeNumber,d.verdict,d.specialistId,d.decidedAt]);
        break;
      case 'ReviewClosed':
        await tx.query(`INSERT INTO admin.review_state(contribution_id,closed_at) VALUES ($1,$2)
          ON CONFLICT (contribution_id) DO UPDATE SET closed_at=excluded.closed_at`, [id,d.closedAt]);
        break;
      case 'CorrectionRequested':
        await tx.query(`INSERT INTO admin.review_state(contribution_id,correction_requested_at) VALUES ($1,$2)
          ON CONFLICT (contribution_id) DO UPDATE SET correction_requested_at=excluded.correction_requested_at`, [id,d.requestedAt]);
        break;
    }
  });
}

export async function changeAssignment(tx: SqlDatabase, contributorId: string, specialistId: string | null) {
  const now = new Date().toISOString();
  // Unassigning only touches an existing assignment: a contributor who never had one gets no event.
  const [row] = specialistId === null
    ? await tx.query<{ version: number }>(`UPDATE admin.assignments SET specialist_id=NULL,version=version+1,updated_at=$2
      WHERE contributor_id=$1 AND specialist_id IS NOT NULL RETURNING version`, [contributorId,now])
    : await tx.query<{ version: number }>(`INSERT INTO admin.assignments VALUES ($1,$2,1,$3)
      ON CONFLICT (contributor_id) DO UPDATE SET specialist_id=excluded.specialist_id,version=admin.assignments.version+1,
      updated_at=excluded.updated_at WHERE admin.assignments.specialist_id IS DISTINCT FROM excluded.specialist_id RETURNING version`, [contributorId,specialistId,now]);
  if (!row) return;
  const eventId = randomUUID();
  const payload = { eventId, type: 'ContributorAssignmentChanged', version: 1, occurredAt: now,
    data: { contributorId, specialistId, assignmentVersion: row.version } };
  await tx.query('INSERT INTO admin.assignment_outbox(event_id,contributor_id,payload,created_at) VALUES ($1,$2,$3,$4)', [eventId,contributorId,JSON.stringify(payload),now]);
}
