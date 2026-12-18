import { describe, expect, it, vi } from 'vitest';
import { acceptEvent, changeAssignment } from './events.js';
import { relay } from './kafka.js';
import type { SqlDatabase } from './database.js';

const id = 'c1268c48-b41d-4be9-bafe-d694fefa7315';
const eventId = 'e8e2665b-17fe-4f44-a367-13f9f5328897';

function fakeDatabase(rows: unknown[][]) {
  const calls: { statement: string; params?: readonly unknown[] }[] = [];
  const db: SqlDatabase = {
    async query<T>(statement: string, params?: readonly unknown[]) {
      calls.push({ statement, params });
      return (rows.shift() ?? []) as T[];
    },
    async transaction(work) { return work(db); },
    async close() {},
  };
  const transaction = vi.spyOn(db, 'transaction');
  return { db, calls, transaction };
}

describe('Event projections and outbox', () => {
  const event = { eventId, type: 'UserRegistered', version: 1, occurredAt: '2026-12-01T00:00:00Z',
    data: { userId: id, fullName: 'Fixture', roles: ['CONTRIBUTOR'], status: 'ACTIVE', version: 1,
      createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' } };

  it('deduplicates inside the same transaction as the snapshot update', async () => {
    const { db,calls,transaction } = fakeDatabase([[{event_id:eventId}],[],[]]);
    await acceptEvent(db,'identity.users',id,JSON.stringify(event));
    await acceptEvent(db,'identity.users',id,JSON.stringify(event));
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(calls.filter((call) => call.statement.includes('INSERT INTO admin.people'))).toHaveLength(1);
    expect(calls[0].params).toEqual([eventId]);
  });

  it('ignores unknown events and rejects unsupported versions and wrong keys before writing', async () => {
    const { db,calls } = fakeDatabase([]);
    await acceptEvent(db,'identity.users',id,JSON.stringify({...event,type:'Unknown'}));
    await expect(acceptEvent(db,'identity.users',id,JSON.stringify({...event,version:2}))).rejects.toThrow();
    await expect(acceptEvent(db,'identity.users',eventId,JSON.stringify(event))).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('creates a versioned outbox event and skips unchanged assignments', async () => {
    const { db,calls } = fakeDatabase([[{version:2}],[],[]]);
    await changeAssignment(db,id,null);
    const payload = JSON.parse(String(calls[1].params?.[2])) as { data: object; type: string };
    expect(payload.type).toBe('ContributorAssignmentChanged');
    expect(payload.data).toEqual({ contributorId:id,specialistId:null,assignmentVersion:2 });
    await changeAssignment(db,id,null);
    expect(calls.filter((c) => c.statement.includes('INSERT INTO admin.assignment_outbox'))).toHaveLength(1);
  });

  it('unassigns only an existing assignment and never inserts one', async () => {
    const { db,calls } = fakeDatabase([[]]);
    await changeAssignment(db,id,null);
    expect(calls).toHaveLength(1);
    expect(calls[0].statement).toMatch(/^UPDATE admin\.assignments/);
    expect(calls[0].statement).toContain('specialist_id IS NOT NULL');
  });

  it('marks published only after the Kafka send succeeds', async () => {
    const payload = { eventId, type:'ContributorAssignmentChanged' };
    const row = { seq:'1',event_id:eventId,contributor_id:id,payload };
    const { db,calls } = fakeDatabase([[row],[]]);
    const send = vi.fn().mockResolvedValue(undefined);
    await relay(db,{send});
    expect(send).toHaveBeenCalledWith({messages:[{topic:'admin.assignments',key:id,value:JSON.stringify(payload),headers:{eventId,type:payload.type}}]});
    expect(calls[1].statement).toContain('SET published_at');
    const failed = fakeDatabase([[row]]);
    await expect(relay(failed.db,{send:vi.fn().mockRejectedValue(new Error('offline'))})).rejects.toThrow();
    expect(failed.calls).toHaveLength(1);
  });
});
