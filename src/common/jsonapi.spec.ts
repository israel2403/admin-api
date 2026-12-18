import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { ApiException } from './api-error.js';
import { checkAccept, checkContentType, JSON_API } from './jsonapi-media.js';
import { contributorLinks, contributorResource, createAttributes, EmptyQuery, listDocument, readQuery, specialistLink, specialistResource } from './jsonapi.js';
import { CreateSpecialistDto } from '../specialists/dto/create-specialist.dto.js';
import { ContributorQueryDto } from '../contributors/dto/contributor-query.dto.js';
import { InMemorySpecialistRepository } from '../specialists/in-memory-specialist.repository.js';
import { InMemoryContributorRepository } from '../contributors/in-memory-contributor.repository.js';
import { InMemoryContributionStatsRepository } from '../analytics/in-memory-contribution-stats.repository.js';
import { SpecialistsService } from '../specialists/specialists.service.js';
import { ContributorsService } from '../contributors/contributors.service.js';
import { buildSeed } from '../../test/seed.js';

function failureOf(call: () => unknown): ApiException {
  try { call(); } catch (error) {
    if (error instanceof ApiException) return error;
    throw error;
  }
  throw new Error('Expected JSON:API failure');
}

const specialistInput = {
  password: "test-password",
  name: 'Especialista de prueba', email: 'specialist@example.invalid',
  institution: 'Institución de prueba', variantCodes: ['zongolica-ver'],
};
const create = (type: string, attributes: object) => ({ data: { type, attributes } });
const id = 'c1268c48-b41d-4be9-bafe-d694fefa7315';

describe('JSON:API negotiation', () => {
  it('matches identity media support and rejects arbitrary content parameters', () => {
    expect(() => checkContentType(JSON_API)).not.toThrow();
    expect(() => checkContentType(JSON_API + ';profile="https://example.invalid/profile"')).not.toThrow();
    for (const media of [undefined, 'application/json', JSON_API + ';charset=utf-8', JSON_API + ';ext="urn:example"', JSON_API + ';q=1']) {
      const error = failureOf(() => checkContentType(media));
      expect(error.getStatus()).toBe(415);
      expect(error.errors[0].code).toBe('UNSUPPORTED_MEDIA_TYPE');
    }
  });

  it('honors ranges, quality and unsupported exact alternatives', () => {
    for (const media of [undefined, '', '*/*', 'application/*', 'application/*+json', JSON_API,
      JSON_API + ';profile="https://example.invalid/profile"', 'text/html, */*;q=0.1']) {
      expect(() => checkAccept(media)).not.toThrow();
    }
    for (const media of ['text/html', 'application/json', JSON_API + ';q=0, */*;q=1',
      JSON_API + ';charset=utf-8, */*', JSON_API + ';ext="urn:example"', JSON_API + ';q=2', 'application']) {
      const error = failureOf(() => checkAccept(media));
      expect(error.getStatus()).toBe(406);
      expect(error.errors[0].code).toBe('NOT_ACCEPTABLE');
    }
  });
});

describe('JSON:API input and serialization', () => {
  it('rejects invalid resource envelopes, ids and types with the identity catalog', () => {
    const wrong = failureOf(() => createAttributes(create('contributors', specialistInput), 'specialists', CreateSpecialistDto));
    expect(wrong.errors[0]).toMatchObject({ status: '409', code: 'RESOURCE_TYPE_CONFLICT', source: { pointer: '/data/type' } });
    const client = failureOf(() => createAttributes({ data: { type: 'specialists', id, attributes: specialistInput } }, 'specialists', CreateSpecialistDto));
    expect(client.errors[0]).toMatchObject({ status: '403', code: 'CLIENT_ID_NOT_SUPPORTED', source: { pointer: '/data/id' } });
    expect(failureOf(() => createAttributes({ data: null }, 'specialists', CreateSpecialistDto)).errors[0].code)
      .toBe('INVALID_DOCUMENT');
  });

  it('aggregates field errors and retains the HTTP status policy', () => {
    const attrs = { ...specialistInput, email: 'bad', name: '  ', variantCodes: [] };
    const error = failureOf(() => createAttributes(create('specialists', attrs), 'specialists', CreateSpecialistDto));
    expect(error.getStatus()).toBe(422);
    expect(error.errors).toMatchObject([
      { code: 'INVALID_VALUE', source: { pointer: '/data/attributes/name' } },
      { code: 'INVALID_VALUE', source: { pointer: '/data/attributes/email' } },
      { code: 'INVALID_VALUE', source: { pointer: '/data/attributes/variantCodes' } },
    ]);
    const mixed = failureOf(() => createAttributes(create('specialists', { ...attrs, extra: 1 }), 'specialists', CreateSpecialistDto));
    expect(mixed.getStatus()).toBe(400);
    expect(mixed.errors).toContainEqual(expect.objectContaining({ code: 'UNSUPPORTED_FIELD', source: { pointer: '/data/attributes/extra' } }));
  });

  it('maps bracketed filters and aggregates unknown or invalid query parameters', () => {
    const mapping = { 'filter[specialist]': 'specialistId', 'filter[unassigned]': 'unassigned' };
    const query = readQuery(`/api/v1/admin/contributors?filter[specialist]=${id.toUpperCase()}&include=specialist`,
      ContributorQueryDto, mapping, 'specialist');
    expect(query.filters.specialistId).toBe(id);
    expect(query.include).toBe(true);
    const error = failureOf(() => readQuery('/api/v1/admin/contributors?filter[bogus]=1&filter[unassigned]=1',
      ContributorQueryDto, mapping, 'specialist'));
    expect(error.getStatus()).toBe(400);
    expect(error.errors).toMatchObject([
      { code: 'UNSUPPORTED_QUERY_PARAMETER', source: { parameter: 'filter[bogus]' } },
      { code: 'INVALID_VALUE', source: { parameter: 'filter[unassigned]' } },
    ]);
    expect(readQuery('/api/v1/admin/categories', EmptyQuery, {}).include).toBe(false);
  });

  it('decodes to-one and to-many linkage with UUIDs and null', () => {
    expect(specialistLink({ data: null })).toBeNull();
    expect(specialistLink({ data: { type: 'specialists', id: id.toUpperCase() } })).toBe(id);
    expect(contributorLinks({ data: [{ type: 'contributors', id }] })).toEqual([id]);
    expect(failureOf(() => specialistLink({ data: { type: 'contributors', id } })).getStatus()).toBe(409);
    expect(failureOf(() => contributorLinks({ data: [] })).getStatus()).toBe(400);
  });

  it('moves object references out of attributes and rejects bulk assignments atomically', async () => {
    const seed = buildSeed();
    const specialistsRepo = new InMemorySpecialistRepository(seed.specialists);
    const contributorsRepo = new InMemoryContributorRepository(seed.contributors);
    const stats = new InMemoryContributionStatsRepository(seed.records);
    const specialists = new SpecialistsService(specialistsRepo, contributorsRepo, stats);
    const contributors = new ContributorsService(contributorsRepo, specialistsRepo, stats);
    const active = (await specialists.list({ variant: 'zongolica-ver', status: 'ACTIVE' }))[0];
    const correct = (await contributors.list({ variant: 'zongolica-ver', unassigned: 'true' }))[0];
    const wrong = await contributors.list({ variant: 'huasteca-hgo', unassigned: 'true' });
    const result = await specialists.bulkAssign(active.id, [correct.id, wrong[0].id, wrong[1].id]).catch((error: unknown) => {
      if (error instanceof ApiException) return error;
      throw error;
    });
    if (!(result instanceof ApiException)) throw new Error('Expected assignment failure');
    expect(result.getStatus()).toBe(409);
    expect(result.errors).toMatchObject([
      { code: 'INVALID_STATE_TRANSITION', source: { pointer: '/data/1' } },
      { code: 'INVALID_STATE_TRANSITION', source: { pointer: '/data/2' } },
    ]);
    expect((await contributors.list({ unassigned: 'true' })).some((row) => row.id === correct.id)).toBe(true);
    const assigned = await contributors.assign(correct.id, active.id);
    const doc = contributorResource(assigned);
    expect(doc.attributes).not.toHaveProperty('specialistId');
    expect(doc.attributes).not.toHaveProperty('specialistName');
    expect(doc.relationships?.specialist?.data).toEqual({ type: 'specialists', id: active.id });
    const self = '/api/v1/admin/specialists';
    const resource = specialistResource(active);
    expect(listDocument([resource], self)).toMatchObject({ data: [resource], meta: { total: 1 }, links: { self } });
    expect(resource.relationships?.contributors?.data).toBeUndefined();
  });
});
