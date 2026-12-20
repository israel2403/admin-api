import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { configuration } from '../data/config.js';
import { publication } from './release.dto.js';
import { InMemoryReleases } from './release.repository.js';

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
