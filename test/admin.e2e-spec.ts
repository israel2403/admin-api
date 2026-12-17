import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/configure-app.js';
import { JSON_API } from '../src/common/jsonapi-media.js';
import type { SpecialistView } from '../src/specialists/specialist.js';
import type { ContributorView } from '../src/contributors/contributor.js';
import type { ApiErrorItem } from '../src/common/api-error.js';

type Identifier = { type: string; id: string };
type Resource<A> = Identifier & {
  attributes: A;
  relationships?: Record<string, { data?: Identifier | Identifier[] | null; links?: { related?: string } }>;
};
type SpecialistRow = Resource<Omit<SpecialistView, 'id'>>;
type ContributorRow = Resource<Omit<ContributorView, 'id' | 'specialistId'>>;
type ErrorBody = { errors: ApiErrorItem[] };

const missing = '00000000-0000-4000-8000-000000000000';
const identifier = (type: string, id: string) => ({ type, id });
const specialistLink = (id: string | null) => ({ data: id === null ? null : identifier('specialists', id) });
const contributorLinks = (ids: string[]) => ({ data: ids.map((id) => identifier('contributors', id)) });
const create = (type: string, attributes: object) => ({ data: { type, attributes } });
const specialistInput = {
  name: 'Especialista de prueba', email: 'specialist@example.invalid',
  institution: 'Institución de prueba', variantCodes: ['zongolica-ver'],
};
const contributorInput = {
  name: 'Colaborador de prueba', email: 'contributor@example.invalid', community: 'Comunidad de prueba',
  variantCode: 'zongolica-ver', ageYears: 30, gender: 'F',
};

function specialistId(row: ContributorRow): string | null {
  const link = row.relationships?.specialist?.data;
  return link && !Array.isArray(link) ? link.id : null;
}

describe('Admin JSON:API', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });
  afterEach(async () => { await app.close(); });

  const http = () => request(app.getHttpServer());
  const get = (path: string) => http().get(path).set('Accept', JSON_API);
  const post = (path: string, body: object) => http().post(path).set('Accept', JSON_API)
    .set('Content-Type', JSON_API).send(JSON.stringify(body));
  const patch = (id: string, specialist: string | null) => http().patch(`/api/v1/contributors/${id}/relationships/specialist`)
    .set('Accept', JSON_API).set('Content-Type', JSON_API).send(JSON.stringify(specialistLink(specialist)));
  const bulk = (id: string, contributors: string[]) => post(`/api/v1/specialists/${id}/relationships/contributors`, contributorLinks(contributors));

  async function specialists(): Promise<SpecialistRow[]> {
    return (await get('/api/v1/specialists').expect(200)).body.data as SpecialistRow[];
  }
  async function contributors(): Promise<ContributorRow[]> {
    return (await get('/api/v1/contributors').expect(200)).body.data as ContributorRow[];
  }
  function find<T>(list: T[], predicate: (entry: T) => boolean): T {
    const entry = list.find(predicate);
    if (!entry) throw new Error('Missing seed entry');
    return entry;
  }
  async function active(variant = 'zongolica-ver') {
    return find(await specialists(), (row) => row.attributes.status === 'ACTIVE' && row.attributes.variantCodes.includes(variant));
  }
  async function unassigned(variant = 'zongolica-ver') {
    return find(await contributors(), (row) => row.attributes.variantCode === variant && specialistId(row) === null);
  }

  it('returns split reference lists with resource types, ids, attributes, links and total', async () => {
    const variants = await get('/api/v1/variants').expect(200).expect('Content-Type', JSON_API);
    expect(variants.body.meta).toEqual({ total: 4 });
    expect(variants.body.links).toEqual({ self: '/api/v1/variants' });
    expect(variants.body.data.map((item: Identifier) => item.id)).toEqual(['zongolica-ver', 'huasteca-hgo', 'sierra-pue', 'otra']);
    expect(variants.body.data[0]).toEqual({
      type: 'variants', id: 'zongolica-ver', attributes: { label: 'Zongolica', region: 'Veracruz' },
    });
    const categories = await get('/api/v1/categories').expect(200);
    expect(categories.body.data).toHaveLength(7);
    expect(categories.body.data[0]).toEqual({ type: 'categories', id: 'naturaleza', attributes: { label: 'Naturaleza' } });
  });

  it('rejects non-JSON:API request content before parsing and unacceptable Accept', async () => {
    const bad = await http().post('/api/v1/specialists').send(create('specialists', specialistInput))
      .expect(415).expect('Content-Type', JSON_API);
    expect((bad.body as ErrorBody).errors[0]).toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE', status: '415' });
    for (const contentType of [JSON_API + ';charset=UTF-8', JSON_API + ';ext="https://example.invalid/ext"']) {
      await http().post('/api/v1/specialists').set('Content-Type', contentType)
        .send(JSON.stringify(create('specialists', specialistInput))).expect(415);
    }
    const unacceptable = await http().get('/api/v1/variants').set('Accept', 'text/html').expect(406).expect('Content-Type', JSON_API);
    expect((unacceptable.body as ErrorBody).errors[0]).toMatchObject({ code: 'NOT_ACCEPTABLE', status: '406' });
    await http().get('/api/v1/variants').set('Accept', `${JSON_API};q=0, */*;q=1`).expect(406);
    await http().get('/api/v1/variants').set('Accept', `${JSON_API};charset=utf-8, */*`).expect(406);
    await http().get('/api/v1/variants').set('Accept', '*/*').expect(200);
    await http().get('/api/v1/variants').expect(200);
  });

  it('returns a JSON:API 404 on missing routes and IDs and echoes valid request ids', async () => {
    for (const path of ['/catalog', '/api/v1/catalog', '/api/v1/specialists/not-a-uuid', `/api/v1/specialists/${missing}`]) {
      const notFound = await get(path).set('X-Request-Id', 'request-fixture-123').expect(404)
        .expect('Content-Type', JSON_API).expect('X-Request-Id', 'request-fixture-123');
      expect((notFound.body as ErrorBody).errors[0]).toMatchObject({ code: 'RESOURCE_NOT_FOUND', status: '404' });
    }
    const regenerated = await get('/api/v1/variants').set('X-Request-Id', 'bad!').expect(200);
    expect(regenerated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns MALFORMED_JSON for invalid JSON and INVALID_DOCUMENT for an invalid envelope', async () => {
    const malformed = await http().post('/api/v1/specialists').set('Content-Type', JSON_API).send('{').expect(400);
    expect((malformed.body as ErrorBody).errors[0].code).toBe('MALFORMED_JSON');
    const invalid = await post('/api/v1/specialists', { data: null }).expect(400);
    expect((invalid.body as ErrorBody).errors[0]).toMatchObject({ code: 'INVALID_DOCUMENT', source: { pointer: '/data' } });
  });

  it('lists specialists with counts and related links only, and applies bracketed filters', async () => {
    const list = await specialists();
    expect(list).toHaveLength(6);
    expect(list.filter((row) => row.attributes.status === 'INVITED')).toHaveLength(1);
    for (const row of list) {
      expect(row.type).toBe('specialists');
      expect(typeof row.attributes.reviewedTakes).toBe('number');
      expect(row.relationships?.contributors?.data).toBeUndefined();
      expect(row.relationships?.contributors?.links?.related).toContain('/api/v1/contributors?');
    }
    for (const [filter, expected] of [['variant]=zongolica-ver', 2], ['status]=INVITED', 1], ['search]=cuauhtle', 1]] as const) {
      const url = `/api/v1/specialists?filter[${filter}`;
      const response = await get(url).expect(200);
      expect(response.body.meta.total).toBe(expected);
      expect(response.body.data).toHaveLength(expected);
    }
  });

  it('includes assigned contributor resources only on explicit request, with linkage', async () => {
    const specialist = find(await specialists(), (row) => row.attributes.contributorCount > 0);
    const url = `/api/v1/specialists/${specialist.id}`;
    const plain = await get(url).expect(200);
    expect(plain.body.included).toBeUndefined();
    const detail = await get(url + '?include=contributors').expect(200);
    const data = detail.body.data as SpecialistRow;
    const related = detail.body.included as ContributorRow[];
    expect(data.id).toBe(specialist.id);
    expect(data.attributes).not.toHaveProperty('contributors');
    expect(related).toHaveLength(specialist.attributes.contributorCount);
    expect(data.relationships?.contributors?.data).toEqual(related.map((item) => identifier('contributors', item.id)));
    for (const item of related) expect(specialistId(item)).toBe(specialist.id);
  });

  it('returns contributor relationships and deduplicated included specialists', async () => {
    const response = await get('/api/v1/contributors?include=specialist').expect(200);
    const rows = response.body.data as ContributorRow[];
    const included = response.body.included as SpecialistRow[];
    expect(response.body.meta.total).toBe(40);
    expect(response.body.links.self).toBe('/api/v1/contributors?include=specialist');
    const linked = new Set(rows.flatMap((row) => specialistId(row) ?? []));
    expect(included.length).toBe(linked.size);
    expect(new Set(included.map((item) => item.id))).toEqual(linked);
    for (const row of rows) {
      expect(row.attributes).not.toHaveProperty('specialistName');
      expect(row.attributes).not.toHaveProperty('specialistId');
      expect(row.type).toBe('contributors');
    }
    const list = await get('/api/v1/contributors?filter[unassigned]=true&include=specialist').expect(200);
    expect(list.body.data).toHaveLength(8);
    expect(list.body.included).toEqual([]);
    expect((list.body.data as ContributorRow[]).every((row) => specialistId(row) === null)).toBe(true);
    expect((await get('/api/v1/contributors?filter[variant]=otra').expect(200)).body.meta.total).toBe(10);
  });

  it('creates both resource types with 201 and Location, rejecting duplicate emails across directories', async () => {
    const specialist = await post('/api/v1/specialists', create('specialists', specialistInput)).expect(201);
    expect(specialist.body.data.attributes.status).toBe('INVITED');
    expect(specialist.body.data.attributes.contributorCount).toBe(0);
    expect(specialist.headers.location).toBe(`/api/v1/specialists/${specialist.body.data.id}`);
    const contributor = await post('/api/v1/contributors', create('contributors', contributorInput)).expect(201);
    expect(contributor.body.data.attributes.alias).toMatch(/^COL-ZON-\d+$/);
    expect(specialistId(contributor.body.data as ContributorRow)).toBeNull();
    expect(contributor.headers.location).toBe(`/api/v1/contributors/${contributor.body.data.id}`);
    for (const [type, attributes] of [
      ['specialists', specialistInput], ['contributors', contributorInput],
      ['contributors', { ...contributorInput, email: specialistInput.email.toUpperCase() }],
    ] as const) {
      const duplicate = await post(`/api/v1/${type}`, create(type, attributes)).expect(409);
      expect((duplicate.body as ErrorBody).errors[0]).toMatchObject({
        code: 'EMAIL_ALREADY_REGISTERED', source: { pointer: '/data/attributes/email' },
      });
    }
  });

  it('returns one validation error for each invalid field, and enforces client id and resource type policies', async () => {
    const validation = await post('/api/v1/specialists', create('specialists', {
      ...specialistInput, name: '   ', email: 'invalid', variantCodes: [],
    })).expect(422);
    expect((validation.body as ErrorBody).errors.map((item) => item.source)).toEqual([
      { pointer: '/data/attributes/name' }, { pointer: '/data/attributes/email' }, { pointer: '/data/attributes/variantCodes' },
    ]);
    for (const attributes of [
      { ...contributorInput, ageYears: -1 }, { ...contributorInput, ageYears: 121 },
      { ...contributorInput, variantCode: 'unknown' }, { ...contributorInput, gender: 'Q' },
    ]) await post('/api/v1/contributors', create('contributors', attributes)).expect(422);
    const type = await post('/api/v1/specialists', create('contributors', specialistInput)).expect(409);
    expect((type.body as ErrorBody).errors[0]).toMatchObject({ code: 'RESOURCE_TYPE_CONFLICT', source: { pointer: '/data/type' } });
    const clientId = await post('/api/v1/specialists', { data: { type: 'specialists', id: missing, attributes: specialistInput } }).expect(403);
    expect((clientId.body as ErrorBody).errors[0]).toMatchObject({ code: 'CLIENT_ID_NOT_SUPPORTED', source: { pointer: '/data/id' } });
  });

  it('accepts empty filters and rejects unknown filters with their parameter', async () => {
    await get('/api/v1/specialists?filter[search]=&filter[variant]=&filter[status]=').expect(200);
    await get('/api/v1/contributors?filter[search]=&filter[variant]=&filter[specialist]=&filter[unassigned]=&filter[status]=').expect(200);
    const invalid = await get('/api/v1/contributors?filter[bogus]=1').expect(400);
    expect((invalid.body as ErrorBody).errors[0]).toMatchObject({
      code: 'UNSUPPORTED_QUERY_PARAMETER', source: { parameter: 'filter[bogus]' },
    });
    const boolean = await get('/api/v1/contributors?filter[unassigned]=1').expect(422);
    expect((boolean.body as ErrorBody).errors[0].source).toEqual({ parameter: 'filter[unassigned]' });
  });

  it('assigns, reassigns and clears the to-one relationship with PATCH', async () => {
    const first = await active();
    const second = find(await specialists(), (row) => row.id !== first.id && row.attributes.status === 'ACTIVE' &&
      row.attributes.variantCodes.includes('zongolica-ver'));
    const user = await unassigned();
    for (const id of [first.id, second.id, null]) {
      const response = await patch(user.id, id).expect(200).expect('Content-Type', JSON_API);
      expect(response.body).toEqual(specialistLink(id));
      expect(specialistId(find(await contributors(), (row) => row.id === user.id))).toBe(id);
    }
  });

  it('rejects non-active and wrong-variant specialists and unknown relationship ids', async () => {
    const user = await unassigned();
    const all = await specialists();
    for (const row of [
      find(all, (s) => s.attributes.status === 'INVITED'),
      find(all, (s) => s.attributes.status === 'INACTIVE'),
      find(all, (s) => s.attributes.status === 'ACTIVE' && !s.attributes.variantCodes.includes('zongolica-ver')),
    ]) {
      const rejected = await patch(user.id, row.id).expect(409);
      expect((rejected.body as ErrorBody).errors[0].code).toBe('INVALID_STATE_TRANSITION');
    }
    await patch(missing, (await active()).id).expect(404);
    await patch(user.id, missing).expect(404);
    expect(specialistId(find(await contributors(), (row) => row.id === user.id))).toBeNull();
  });

  it('bulk assigns with 204 and publishes the resulting linkage on the detail endpoint', async () => {
    const specialist = await active();
    const ids = (await contributors()).filter((row) => row.attributes.variantCode === 'zongolica-ver' && specialistId(row) === null)
      .slice(0, 2).map((row) => row.id);
    const result = await bulk(specialist.id, ids).expect(204);
    expect(result.text).toBe('');
    const detail = await get(`/api/v1/specialists/${specialist.id}`).expect(200);
    const links = (detail.body.data as SpecialistRow).relationships?.contributors?.data;
    expect(links).toEqual(expect.arrayContaining(ids.map((id) => identifier('contributors', id))));
  });

  it('bulk failures return one pointer per bad contributor and leave every assignment untouched', async () => {
    const specialist = await active();
    const valid = await unassigned();
    const wrong1 = await unassigned('huasteca-hgo');
    const wrong2 = await unassigned('sierra-pue');
    const response = await bulk(specialist.id, [valid.id, wrong1.id, wrong2.id]).expect(409);
    expect((response.body as ErrorBody).errors).toMatchObject([
      { status: '409', code: 'INVALID_STATE_TRANSITION', source: { pointer: '/data/1' } },
      { status: '409', code: 'INVALID_STATE_TRANSITION', source: { pointer: '/data/2' } },
    ]);
    expect(specialistId(find(await contributors(), (row) => row.id === valid.id))).toBeNull();
    await bulk(specialist.id, [missing]).expect(404);
    const inactive = find(await specialists(), (row) => row.attributes.status === 'INACTIVE');
    const inactiveResult = await bulk(inactive.id, [wrong2.id]).expect(409);
    expect((inactiveResult.body as ErrorBody).errors[0].source).toEqual({ pointer: '/data/0' });
  });

  it('keeps analytics resources consistent and includes specialist linkage', async () => {
    const summaryResponse = await get('/api/v1/analytics/summary').expect(200);
    expect(summaryResponse.body.data).toMatchObject({ type: 'analytics-summaries', id: 'current' });
    const summary = summaryResponse.body.data.attributes;
    const category = (await get('/api/v1/analytics/by-category').expect(200)).body.data as Resource<{ contributions: number; validatedTakes: number }>[];
    const variant = (await get('/api/v1/analytics/by-variant').expect(200)).body.data as Resource<{ contributions: number }>[];
    const weekly = (await get('/api/v1/analytics/weekly?filter[weeks]=12').expect(200)).body.data as Resource<{ received: number; validated: number; weekStart: string }>[];
    expect(category.reduce((sum, row) => sum + row.attributes.contributions, 0) * 3).toBe(summary.takes);
    expect(category.reduce((sum, row) => sum + row.attributes.validatedTakes, 0)).toBe(summary.validatedTakes);
    expect(variant.reduce((sum, row) => sum + row.attributes.contributions, 0)).toBe(summary.contributions);
    expect(weekly.reduce((sum, row) => sum + row.attributes.received, 0)).toBe(summary.takes);
    expect(weekly.reduce((sum, row) => sum + row.attributes.validated, 0)).toBe(summary.validatedTakes);
    expect(summary.validatedTakes + summary.rejectedTakes + summary.pendingReview).toBe(summary.takes);
    expect(weekly.every((row) => row.type === 'weekly-stats' && row.id === row.attributes.weekStart.slice(0, 10))).toBe(true);
    const workload = (await get('/api/v1/analytics/by-specialist').expect(200)).body.data as Resource<unknown>[];
    for (const item of workload) expect(item.relationships?.specialist?.data).toEqual(identifier('specialists', item.id));
  });

  it('validates weekly range and preserves CORS and the disabled Express powered-by header', async () => {
    for (const weeks of ['0', '53', 'abc']) await get(`/api/v1/analytics/weekly?filter[weeks]=${weeks}`).expect(422);
    expect((await get('/api/v1/analytics/weekly?filter[weeks]=4').expect(200)).body.data).toHaveLength(4);
    const allowed = await get('/api/v1/variants').set('Origin', 'http://localhost:5173').expect(200);
    expect(allowed.headers['x-powered-by']).toBeUndefined();
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const denied = await get('/api/v1/variants').set('Origin', 'http://evil.example').expect(200);
    expect(denied.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });
});
