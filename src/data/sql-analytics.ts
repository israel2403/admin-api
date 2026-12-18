import type { SqlDatabase } from './database.js';
import { WEEK_MS, weekStartUtc } from '../analytics/weeks.js';

export interface Summary {
  contributors: number; activeContributors: number; specialists: number; activeSpecialists: number;
  unassignedContributors: number; contributions: number; takes: number; validatedTakes: number;
  rejectedTakes: number; correctionsRequested: number; pendingReview: number;
}
const contributionStats = `WITH records AS (
  SELECT c.*,cardinality(c.takes) AS received,
    (SELECT count(*)::int FROM admin.verdicts v WHERE v.contribution_id=c.id AND v.take_number=ANY(c.takes) AND v.verdict='CORRECT') AS correct,
    (SELECT count(*)::int FROM admin.verdicts v WHERE v.contribution_id=c.id AND v.take_number=ANY(c.takes) AND v.verdict='INCORRECT') AS incorrect,
    EXISTS(SELECT 1 FROM admin.review_state r WHERE r.contribution_id=c.id AND r.correction_requested_at IS NOT NULL) AS correction
  FROM admin.contributions c WHERE c.deleted_at IS NULL
)`;
export class SqlAnalytics {
  constructor(private readonly db: SqlDatabase) {}
  async summary(): Promise<Summary> {
    const [row] = await this.db.query<Summary>(contributionStats + ` SELECT
      (SELECT count(*)::int FROM admin.people WHERE 'CONTRIBUTOR'=ANY(roles)) AS contributors,
      (SELECT count(*)::int FROM admin.people WHERE 'CONTRIBUTOR'=ANY(roles) AND status='ACTIVE') AS "activeContributors",
      (SELECT count(*)::int FROM admin.people WHERE 'SPECIALIST'=ANY(roles)) AS specialists,
      (SELECT count(*)::int FROM admin.people WHERE 'SPECIALIST'=ANY(roles) AND status='ACTIVE') AS "activeSpecialists",
      (SELECT count(*)::int FROM admin.people p LEFT JOIN admin.assignments a ON a.contributor_id=p.id
        WHERE 'CONTRIBUTOR'=ANY(p.roles) AND a.specialist_id IS NULL) AS "unassignedContributors",
      count(*)::int AS contributions,coalesce(sum(received),0)::int AS takes,
      coalesce(sum(correct),0)::int AS "validatedTakes",coalesce(sum(incorrect),0)::int AS "rejectedTakes",
      count(*) FILTER (WHERE correction)::int AS "correctionsRequested",
      coalesce(sum(received-correct-incorrect),0)::int AS "pendingReview" FROM records`);
    return row;
  }
  async byCategory() {
    return { data: await this.db.query<{ code: string; label: string; contributions: number; validatedTakes: number }>(contributionStats + `
      SELECT cat.code,cat.label,count(r.id)::int AS contributions,coalesce(sum(r.correct),0)::int AS "validatedTakes"
      FROM admin.categories cat LEFT JOIN records r ON r.category_code=cat.code GROUP BY cat.code ORDER BY cat.sort_order`) };
  }
  async byVariant() {
    return { data: await this.db.query<{ code: string; label: string; contributions: number; contributors: number; specialists: number }>(`
      SELECT v.code,v.label,
        (SELECT count(*)::int FROM admin.contributions c WHERE c.variant_code=v.code AND c.deleted_at IS NULL) AS contributions,
        (SELECT count(*)::int FROM admin.people p JOIN LATERAL
          (SELECT variant_code FROM admin.contributions WHERE contributor_id=p.id AND deleted_at IS NULL ORDER BY created_at DESC,id DESC LIMIT 1) c ON true
          WHERE 'CONTRIBUTOR'=ANY(p.roles) AND c.variant_code=v.code) AS contributors,
        (SELECT count(*)::int FROM admin.people p JOIN admin.specialist_profiles s ON s.person_id=p.id
          WHERE 'SPECIALIST'=ANY(p.roles) AND v.code=ANY(s.variants)) AS specialists
      FROM admin.variants v ORDER BY v.sort_order`) };
  }
  async weekly(weeks: number) {
    const start = weekStartUtc(new Date()).getTime()-(weeks-1)*WEEK_MS;
    const rows = await this.db.query<{ weekStart: string; received: number; validated: number }>(contributionStats + `
      SELECT week AS "weekStart",coalesce(sum(r.received),0)::int AS received,coalesce(sum(r.correct),0)::int AS validated
      FROM generate_series($1::timestamptz,$2::timestamptz,interval '7 days') AS weeks(week)
      LEFT JOIN records r ON r.created_at>=week AND r.created_at<week+interval '7 days' GROUP BY week ORDER BY week`,
    [new Date(start).toISOString(),weekStartUtc(new Date()).toISOString()]);
    return { data: rows.map((row) => ({ ...row, weekStart: new Date(row.weekStart).toISOString() })) };
  }
  async bySpecialist() {
    return { data: await this.db.query<{ id: string; name: string; contributors: number; reviewedTakes: number; pendingReviews: number }>(contributionStats + `
      SELECT p.id,p.full_name AS name,count(DISTINCT a.contributor_id)::int AS contributors,
        coalesce(sum(r.correct+r.incorrect),0)::int AS "reviewedTakes",
        coalesce(sum(r.received-r.correct-r.incorrect),0)::int AS "pendingReviews"
      FROM admin.people p LEFT JOIN admin.assignments a ON a.specialist_id=p.id
      LEFT JOIN records r ON r.contributor_id=a.contributor_id WHERE 'SPECIALIST'=ANY(p.roles) GROUP BY p.id ORDER BY p.full_name,p.id`) };
  }
}
