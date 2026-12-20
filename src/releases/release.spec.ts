import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import type { SqlDatabase } from '../data/database.js';
import { configuration } from '../data/config.js';
import { publication } from './release.dto.js';
import { InMemoryReleases, PostgresReleases } from './release.repository.js';

const host = 'api.invalid';
const env = {
  DATA_SOURCE: 'memory',
  IDENTITY_URL: 'https://identity.invalid',
  IDENTITY_JWKS_URI: 'https://identity.invalid/jwks',
};
const input = (versionCode: number) => ({
  versionCode,
  versionName: '1',
  minVersionCode: 0,
  size: 1,
  notes: '',
  sha256: 'a'.repeat(64),
  downloadUrl: `https://api.invalid/app/tepetl-${versionCode}.apk`,
});
describe('release validation', () => {
  it('requires a bare hostname', () => {
    expect(configuration({ ...env, APP_DOWNLOAD_HOST: host }).downloadHost).toBe(host);
    for (const value of [
      undefined,
      '',
      'https://api.invalid',
      'user@api.invalid',
      'api.invalid:443',
      'api.invalid/path',
      'api.invalid?',
      'bad..host',
      '127.1',
      'api.invalid#',
      'api.invalid\\@evil.invalid',
    ]) {
      expect(() => configuration({ ...env, APP_DOWNLOAD_HOST: value })).toThrow('APP_DOWNLOAD_HOST');
    }
  });
  it('accepts boundaries and rejects incompatible versions and URLs', () => {
    const attributes = { ...input(1), versionName: 'x'.repeat(40), notes: 'ñ'.repeat(1000), minVersionCode: 1 };
    const parse = (changes: object) =>
      publication({ data: { type: 'app-releases', attributes: { ...attributes, ...changes } } }, host);
    expect(parse({})).toEqual(attributes);
    for (const changes of [
      { minVersionCode: 2 },
      { downloadUrl: input(2).downloadUrl },
      { sha256: 'A'.repeat(64) },
      { size: '1' },
    ])
      expect(() => parse(changes)).toThrow();
  });
  it('rejects invalid publication fields without coercing values', () => {
    const valid = input(2);
    const invalid: [keyof typeof valid, unknown][] = [
      ['versionCode', 0], ['versionCode', 2.5], ['versionCode', 2147483648], ['versionCode', '2'],
      ['versionName', ''], ['versionName', 'x'.repeat(41)], ['versionName', 'a\0b'],
      ['minVersionCode', -1], ['minVersionCode', 3], ['minVersionCode', 0.5], ['minVersionCode', '0'],
      ['sha256', 'a'.repeat(63)], ['sha256', 'a'.repeat(65)], ['sha256', 'A'.repeat(64)],
      ['size', 0], ['size', -1], ['size', 1.5], ['size', Number.MAX_SAFE_INTEGER + 1],
      ['size', '1'], ['notes', 'ñ'.repeat(1001)], ['notes', 'a\0b'],
      ['downloadUrl', 'http://api.invalid/app/tepetl-2.apk'],
      ['downloadUrl', 'https://api.invalid:443/app/tepetl-2.apk'],
      ['downloadUrl', 'https://api.invalid@other.invalid/app/tepetl-2.apk'],
      ['downloadUrl', 'https://api.invalid/app/tepetl-2.apk?x=1'],
      ['downloadUrl', 'https://api.invalid/app/tepetl-2.apk#fragment'],
      ['downloadUrl', 'https://api.invalid/other/../app/tepetl-2.apk'],
      ['downloadUrl', 'https://api.invalid/app/tepetl-3.apk'],
    ];
    for (const [key, value] of invalid) {
      expect(() => publication({ data: { type: 'app-releases', attributes: { ...valid, [key]: value } } }, host),
        key).toThrow();
    }
    for (const key of Object.keys(valid)) {
      expect(() => publication({ data: { type: 'app-releases', attributes: { ...valid, [key]: undefined } } }, host),
        key).toThrow();
    }
  });
});
it('keeps withdrawn versions reserved and returns releases newest first', async () => {
  const repo = new InMemoryReleases();
  expect(await repo.latest()).toBeUndefined();
  const first = await repo.publish(input(1), 'admin');
  const second = await repo.publish(input(3), 'admin');
  expect(await repo.latest()).toEqual(second);
  expect(await repo.list()).toEqual([second, first]);
  expect(await repo.withdraw('missing')).toBeUndefined();
  await repo.withdraw(second!.id);
  expect(await repo.latest()).toEqual(first);
  for (const code of [2, 3]) expect(await repo.publish(input(code), 'admin')).toBeUndefined();
  await repo.withdraw(first!.id);
  expect(await repo.latest()).toBeUndefined();
});

describe('PostgreSQL release repository', () => {
  it('checks the highest historical version under a writer lock and uses bound parameters', async () => {
    const statements: { sql: string; params?: readonly unknown[] }[] = [];
    const publishedBy = 'c1268c48-b41d-4be9-bafe-d694fefa7315';
    const release = {
      ...input(2), size: 4294967297, id: 'b263f748-e759-4251-a51c-cbd18e2f3aba',
      publishedBy, publishedAt: new Date('2026-12-19T00:00:00Z'), withdrawnAt: null,
    };
    let inTransaction = false;
    let insertAccepted = true;
    const db: SqlDatabase = {
      async query<T>(sql: string, params?: readonly unknown[]) {
        expect(inTransaction).toBe(true);
        statements.push({ sql, params });
        return (sql.startsWith('INSERT') && insertAccepted ? [release] : []) as T[];
      },
      async transaction(work) {
        inTransaction = true;
        try { return await work(db); } finally { inTransaction = false; }
      },
      async close() {},
    };
    const repo = new PostgresReleases(db);
    const payload = { ...input(2), size: release.size };
    expect(await repo.publish(payload, publishedBy)).toEqual(release);
    expect(statements[0].sql).toContain('LOCK TABLE admin.app_releases IN SHARE ROW EXCLUSIVE MODE');
    expect(statements[1].sql).toContain('WHERE version_code >= $2');
    expect(statements[1].sql).not.toContain('withdrawn_at IS NULL');
    expect(statements[1].sql).toContain('size::float8 AS size');
    expect(statements[1].params?.slice(1)).toEqual([
      2, '1', 0, payload.sha256, payload.size, payload.downloadUrl, '', publishedBy,
    ]);
    insertAccepted = false;
    expect(await repo.publish(payload, publishedBy)).toBeUndefined();
  });
});
