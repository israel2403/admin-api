import { describe, expect, it, vi } from 'vitest';
import { PostgresContributors } from './postgres-repositories.js';
import type { SqlDatabase } from './database.js';

const specialist = 'c1268c48-b41d-4be9-bafe-d694fefa7315';
const first = 'e8e2665b-17fe-4f44-a367-13f9f5328897';
const second = 'b263f748-e759-4251-a51c-cbd18e2f3aba';

function database(variant: string) {
  const statements: string[] = [];
  const db: SqlDatabase = {
    async query<T>(sql: string, params?: readonly unknown[]) {
      statements.push(sql);
      const person = { id: params?.[0], name: 'Fixture', createdAt: '2026-12-01T00:00:00Z', status: 'ACTIVE' };
      let rows: unknown[] = [];
      if (sql.includes("WHERE 'SPECIALIST'=ANY")) rows = [{ ...person, variantCodes: ['zongolica-ver'] }];
      else if (sql.includes("WHERE 'CONTRIBUTOR'=ANY")) rows = [{ ...person, variantCode: params?.[0] === first ? '' : variant }];
      else if (sql.includes('RETURNING version')) rows = [{ version: 1 }];
      return rows as T[];
    },
    async transaction(work) { return work(db); },
    async close() {},
  };
  return { db, statements, transaction: vi.spyOn(db,'transaction') };
}
describe('PostgreSQL assignment adapter', () => {
  it('allows contributors with no contribution and writes assignment and outbox inside one transaction', async () => {
    const {db,statements,transaction} = database('zongolica-ver');
    await new PostgresContributors(db).setSpecialists([first,second],specialist);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(statements.filter((sql) => sql.includes('INSERT INTO admin.assignments'))).toHaveLength(2);
    expect(statements.filter((sql) => sql.includes('INSERT INTO admin.assignment_outbox'))).toHaveLength(2);
  });
  it('validates every contributor before writing any assignment', async () => {
    const {db,statements} = database('huasteca-hgo');
    await expect(new PostgresContributors(db).setSpecialists([first,second],specialist)).rejects.toMatchObject({
      errors:[{code:'INVALID_STATE_TRANSITION',source:{pointer:'/data/1'}}],
    });
    expect(statements.some((sql) => sql.startsWith('INSERT'))).toBe(false);
  });
});
