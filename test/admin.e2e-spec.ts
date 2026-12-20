import { randomUUID } from 'node:crypto';
import { CONFIG } from '../src/data/config.js';
import { TOKEN_VERIFIER, IdentityRegistration } from '../src/data/auth.js';
import { SPECIALIST_REPOSITORY } from '../src/specialists/specialist.repository.js';
import { CONTRIBUTOR_REPOSITORY } from '../src/contributors/contributor.repository.js';
import { CONTRIBUTION_STATS_REPOSITORY } from '../src/analytics/contribution-stats.js';
import { InMemorySpecialistRepository } from '../src/specialists/in-memory-specialist.repository.js';
import { InMemoryContributorRepository } from '../src/contributors/in-memory-contributor.repository.js';
import { InMemoryContributionStatsRepository } from '../src/analytics/in-memory-contribution-stats.repository.js';
import { buildSeed } from './seed.js';
import { ApiException } from '../src/common/api-error.js';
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
  password: "test-password",
  name: 'Especialista de prueba', email: 'specialist@example.invalid',
  institution: 'Institución de prueba', variantCodes: ['zongolica-ver'],
};
const contributorInput = {
  password: "test-password",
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
    const seed = buildSeed();
    const emails = new Set<string>();
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CONFIG).useValue({ source: 'memory', downloadHost: 'api.invalid', identityUrl: 'http://identity.invalid', jwksUri: 'http://identity.invalid/jwks' })
      .overrideProvider(TOKEN_VERIFIER).useValue(async (token: string) => {
        if (!['admin-fixture','contributor-fixture'].includes(token)) throw new Error('invalid token');
        return { sub: 'c1268c48-b41d-4be9-bafe-d694fefa7315', exp: Date.now()/1000+60, roles: [token === 'admin-fixture' ? 'ADMIN' : 'CONTRIBUTOR'] };
      })
      .overrideProvider(IdentityRegistration).useValue({ async register(input: { name: string; email: string }) {
        if (emails.has(input.email.toLowerCase())) throw ApiException.duplicateEmail();
        emails.add(input.email.toLowerCase());
        const id = randomUUID();
        return { id, document: { data: { type: 'users', id, attributes: { fullname: input.name } } } };
      } })
      .overrideProvider(SPECIALIST_REPOSITORY).useValue(new InMemorySpecialistRepository(seed.specialists))
      .overrideProvider(CONTRIBUTOR_REPOSITORY).useValue(new InMemoryContributorRepository(seed.contributors))
      .overrideProvider(CONTRIBUTION_STATS_REPOSITORY).useValue(new InMemoryContributionStatsRepository(seed.records))
      .compile();
    app = moduleFixture.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });
  afterEach(async () => { await app.close(); });

  const http = () => request.agent(app.getHttpServer()).set('Authorization', 'Bearer admin-fixture');
  const get = (path: string) => http().get(path).set('Accept', JSON_API);
  const post = (path: string, body: object) => http().post(path).set('Accept', JSON_API)
    .set('Content-Type', JSON_API).send(JSON.stringify(body));
  const patch = (id: string, specialist: string | null) => http().patch(`/api/v1/admin/contributors/${id}/relationships/specialist`)
    .set('Accept', JSON_API).set('Content-Type', JSON_API).send(JSON.stringify(specialistLink(specialist)));
  const bulk = (id: string, contributors: string[]) => post(`/api/v1/admin/specialists/${id}/relationships/contributors`, contributorLinks(contributors));
  describe('Tepetl releases', () => {
    const path = '/api/v1/admin/app-releases';
    const latest = '/api/v1/app-releases/latest';
    const anonymous = () => request(app.getHttpServer());
    const attributes = (versionCode: number) => ({
      versionCode, versionName: '1.0', minVersionCode: 0, sha256: 'a'.repeat(64),
      size: 4294967297, downloadUrl: `https://api.invalid/app/tepetl-${versionCode}.apk`, notes: 'Correcciones',
    });
    const publish = (code: number) => post(path, create('app-releases', attributes(code)));
    const withdraw = (id: string, body: object) => http().patch(path + '/' + id)
      .set('Content-Type', JSON_API).send(JSON.stringify(body));

    it('returns public JSON:API and falls back after withdrawal', async () => {
      const empty = await anonymous().get(latest).expect(404).expect('Content-Type', JSON_API);
      expect(empty.body.errors[0].code).toBe('RESOURCE_NOT_FOUND');
      const first = await publish(2).expect(201);
      const second = await publish(4).expect(201).expect('Cache-Control', 'no-store');
      const id = second.body.data.id as string;
      expect(second.body.data.attributes.publishedBy).toBe('c1268c48-b41d-4be9-bafe-d694fefa7315');
      const response = await anonymous().get(latest).expect(200).expect('Cache-Control', 'public, max-age=300').expect('Content-Type', JSON_API);
      expect(response.body).toEqual({ data: { type: 'app-releases', id, attributes: attributes(4) } });
      await withdraw(id, { withdrawn: false }).expect(422);
      await withdraw(id, { withdrawn: true, size: 42 }).expect(400);
      await withdraw(missing, { withdrawn: true }).expect(404);
      await withdraw(id, { withdrawn: true }).expect(200);
      expect((await anonymous().get(latest).expect(200)).body.data.id).toBe(first.body.data.id);
      const list = await get(path).expect(200);
      expect(list.body.meta.total).toBe(2);
      expect(list.body.data[0].attributes.withdrawnAt).toEqual(expect.any(String));
      for (const code of [4, 3]) {
        expect((await publish(code).expect(409)).body.errors[0].code).toBe('VERSION_CONFLICT');
      }
      await withdraw(first.body.data.id as string, { data: { type: 'app-releases', id: first.body.data.id, attributes: { withdrawn: true } } }).expect(200);
      await anonymous().get(latest).expect(404);
    });

    it('limits the public exception to latest GET and checks media types', async () => {
      await anonymous().get(latest).set('Accept', 'text/plain').expect(406);
      await anonymous().post(latest).expect(404);
      await anonymous().get(path).expect(401);
      await anonymous().post(path).set('Content-Type', JSON_API).expect(401);
      await anonymous().patch(path + '/' + missing).set('Content-Type', JSON_API).expect(401);
      await post(path, create('app-releases', attributes(1))).set('Authorization', 'Bearer contributor-fixture').expect(403);
      await http().post(path).set('Content-Type', 'application/json').send({}).expect(415);
    });

    it('rejects missing, mistyped, unknown and out-of-range attributes', async () => {
      const invalid = (changes: object) => post(path, create('app-releases', { ...attributes(2), ...changes }));
      for (const key of Object.keys(attributes(2))) await invalid({ [key]: undefined }).expect(422);
      for (const changes of [{ versionCode: '2' }, { size: '3' }, { minVersionCode: '0' }, { notes: 1 },
        { versionName: 1 }, { sha256: 1 }, { downloadUrl: 1 }, { publishedBy: missing }]) await invalid(changes).expect(400);
      for (const changes of [{ versionCode: 0 }, { versionCode: 2.5 }, { versionCode: 2147483648 },
        { minVersionCode: -1 }, { minVersionCode: 3 }, { minVersionCode: 0.5 }, { versionName: '' },
        { versionName: 'a'.repeat(41) }, { size: 0 }, { size: 1.5 }, { size: Number.MAX_SAFE_INTEGER + 1 },
        { notes: 'a'.repeat(1001) }, { sha256: 'A'.repeat(64) }, { sha256: '0'.repeat(63) }, { sha256: 'g'.repeat(64) }]) {
        await invalid(changes).expect(422);
      }
      const url = attributes(2).downloadUrl;
      for (const downloadUrl of [url.replace('https:', 'http:'), url.replace('api.invalid', 'evil.invalid'),
        url.replace('api.invalid', 'api.invalid:443'), url.replace('api.invalid', 'user@api.invalid'),
        url.replace('api.invalid', 'api.invalid@evil.invalid'), url + '?a', url + '#', attributes(3).downloadUrl,
        url.replace('/app/', '/other/../app/'), url.replace('.apk', '.zip')]) {
        const result = await invalid({ downloadUrl }).expect(422);
        expect(result.body.errors[0].source.pointer).toBe('/data/attributes/downloadUrl');
      }
    });
  });

  async function specialists(): Promise<SpecialistRow[]> {
    return (await get('/api/v1/admin/specialists').expect(200)).body.data as SpecialistRow[];
  }
  async function contributors(): Promise<ContributorRow[]> {
    return (await get('/api/v1/admin/contributors').expect(200)).body.data as ContributorRow[];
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

  it('allows health without auth and requires ADMIN everywhere else', async () => {
    await request(app.getHttpServer()).get('/api/v1/admin/health').expect(200);
    await request(app.getHttpServer()).get('/api/v1/admin/variants').expect(401).expect('WWW-Authenticate','Bearer');
    await request(app.getHttpServer()).get('/api/v1/admin/variants').set('Authorization','Bearer contributor-fixture').expect(403);
    await request(app.getHttpServer()).get('/api/v1/admin/variants').set('Authorization','Bearer broken').expect(401);
  });

  it('returns split reference lists with resource types, ids, attributes, links and total', async () => {
    const variants = await get('/api/v1/admin/variants').expect(200).expect('Content-Type', JSON_API);
    expect(variants.body.meta).toEqual({ total: 4 });
    expect(variants.body.links).toEqual({ self: '/api/v1/admin/variants' });
    expect(variants.body.data.map((item: Identifier) => item.id)).toEqual(['zongolica-ver', 'huasteca-hgo', 'sierra-pue', 'otra']);
    expect(variants.body.data[0]).toEqual({
      type: 'variants', id: 'zongolica-ver', attributes: { label: 'Zongolica', region: 'Veracruz' },
    });
    const categories = await get('/api/v1/admin/categories').expect(200);
    expect(categories.body.data).toHaveLength(7);
    expect(categories.body.data[0]).toEqual({ type: 'categories', id: 'naturaleza', attributes: { label: 'Naturaleza' } });
  });

  it('rejects non-JSON:API request content before parsing and unacceptable Accept', async () => {
    const bad = await http().post('/api/v1/admin/specialists').send(create('specialists', specialistInput))
      .expect(415).expect('Content-Type', JSON_API);
    expect((bad.body as ErrorBody).errors[0]).toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE', status: '415' });
    for (const contentType of [JSON_API + ';charset=UTF-8', JSON_API + ';ext="https://example.invalid/ext"']) {
      await http().post('/api/v1/admin/specialists').set('Content-Type', contentType)
        .send(JSON.stringify(create('specialists', specialistInput))).expect(415);
    }
    const unacceptable = await http().get('/api/v1/admin/variants').set('Accept', 'text/html').expect(406).expect('Content-Type', JSON_API);
    expect((unacceptable.body as ErrorBody).errors[0]).toMatchObject({ code: 'NOT_ACCEPTABLE', status: '406' });
    await http().get('/api/v1/admin/variants').set('Accept', `${JSON_API};q=0, */*;q=1`).expect(406);
    await http().get('/api/v1/admin/variants').set('Accept', `${JSON_API};charset=utf-8, */*`).expect(406);
    await http().get('/api/v1/admin/variants').set('Accept', '*/*').expect(200);
    await http().get('/api/v1/admin/variants').expect(200);
  });

  it('returns a JSON:API 404 on missing routes and IDs and echoes valid request ids', async () => {
    for (const path of ['/catalog', '/api/v1/admin/catalog', '/api/v1/admin/specialists/not-a-uuid', `/api/v1/admin/specialists/${missing}`]) {
      const notFound = await get(path).set('X-Request-Id', 'request-fixture-123').expect(404)
        .expect('Content-Type', JSON_API).expect('X-Request-Id', 'request-fixture-123');
      expect((notFound.body as ErrorBody).errors[0]).toMatchObject({ code: 'RESOURCE_NOT_FOUND', status: '404' });
    }
    const regenerated = await get('/api/v1/admin/variants').set('X-Request-Id', 'bad!').expect(200);
    expect(regenerated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns MALFORMED_JSON for invalid JSON and INVALID_DOCUMENT for an invalid envelope', async () => {
    const malformed = await http().post('/api/v1/admin/specialists').set('Content-Type', JSON_API).send('{').expect(400);
    expect((malformed.body as ErrorBody).errors[0].code).toBe('MALFORMED_JSON');
    const invalid = await post('/api/v1/admin/specialists', { data: null }).expect(400);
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
      expect(row.relationships?.contributors?.links?.related).toContain('/api/v1/admin/contributors?');
    }
    for (const [filter, expected] of [['variant]=zongolica-ver', 2], ['status]=INVITED', 1], ['search]=cuauhtle', 1]] as const) {
      const url = `/api/v1/admin/specialists?filter[${filter}`;
      const response = await get(url).expect(200);
      expect(response.body.meta.total).toBe(expected);
      expect(response.body.data).toHaveLength(expected);
    }
  });

  it('includes assigned contributor resources only on explicit request, with linkage', async () => {
    const specialist = find(await specialists(), (row) => row.attributes.contributorCount > 0);
    const url = `/api/v1/admin/specialists/${specialist.id}`;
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
    const response = await get('/api/v1/admin/contributors?include=specialist').expect(200);
    const rows = response.body.data as ContributorRow[];
    const included = response.body.included as SpecialistRow[];
    expect(response.body.meta.total).toBe(40);
    expect(response.body.links.self).toBe('/api/v1/admin/contributors?include=specialist');
    const linked = new Set(rows.flatMap((row) => specialistId(row) ?? []));
    expect(included.length).toBe(linked.size);
    expect(new Set(included.map((item) => item.id))).toEqual(linked);
    for (const row of rows) {
      expect(row.attributes).not.toHaveProperty('specialistName');
      expect(row.attributes).not.toHaveProperty('specialistId');
      expect(row.type).toBe('contributors');
    }
    const list = await get('/api/v1/admin/contributors?filter[unassigned]=true&include=specialist').expect(200);
    expect(list.body.data).toHaveLength(8);
    expect(list.body.included).toEqual([]);
    expect((list.body.data as ContributorRow[]).every((row) => specialistId(row) === null)).toBe(true);
    expect((await get('/api/v1/admin/contributors?filter[variant]=otra').expect(200)).body.meta.total).toBe(10);
  });

  it('creates both resource types with 201 and Location, rejecting duplicate emails across directories', async () => {
    const specialist = await post('/api/v1/admin/specialists', create('specialists', specialistInput)).expect(201);
    expect(specialist.body.data.type).toBe('users');
    expect((await specialists()).find((row) => row.id === specialist.body.data.id)?.attributes.contributorCount).toBe(0);
    expect(specialist.headers.location).toBe(`/api/v1/admin/specialists/${specialist.body.data.id}`);
    const contributor = await post('/api/v1/admin/contributors', create('contributors', contributorInput)).expect(201);
    expect(contributor.body.data.type).toBe('users');
    const createdContributor = find(await contributors(), (row) => row.id === contributor.body.data.id);
    expect(createdContributor.attributes.alias).toMatch(/^COL-ZON-\d+$/);
    expect(specialistId(createdContributor)).toBeNull();
    expect(contributor.headers.location).toBe(`/api/v1/admin/contributors/${contributor.body.data.id}`);
    for (const [type, attributes] of [
      ['specialists', specialistInput], ['contributors', contributorInput],
      ['contributors', { ...contributorInput, email: specialistInput.email.toUpperCase() }],
    ] as const) {
      const duplicate = await post(`/api/v1/admin/${type}`, create(type, attributes)).expect(409);
      expect((duplicate.body as ErrorBody).errors[0]).toMatchObject({
        code: 'EMAIL_ALREADY_REGISTERED', source: { pointer: '/data/attributes/email' },
      });
    }
  });

  it('returns one validation error for each invalid field, and enforces client id and resource type policies', async () => {
    const validation = await post('/api/v1/admin/specialists', create('specialists', {
      ...specialistInput, name: '   ', email: 'invalid', variantCodes: [],
    })).expect(422);
    expect((validation.body as ErrorBody).errors.map((item) => item.source)).toEqual([
      { pointer: '/data/attributes/name' }, { pointer: '/data/attributes/email' }, { pointer: '/data/attributes/variantCodes' },
    ]);
    for (const attributes of [
      { ...contributorInput, ageYears: -1 }, { ...contributorInput, ageYears: 121 },
      { ...contributorInput, variantCode: 'unknown' }, { ...contributorInput, gender: 'Q' },
    ]) await post('/api/v1/admin/contributors', create('contributors', attributes)).expect(422);
    const type = await post('/api/v1/admin/specialists', create('contributors', specialistInput)).expect(409);
    expect((type.body as ErrorBody).errors[0]).toMatchObject({ code: 'RESOURCE_TYPE_CONFLICT', source: { pointer: '/data/type' } });
    const clientId = await post('/api/v1/admin/specialists', { data: { type: 'specialists', id: missing, attributes: specialistInput } }).expect(403);
    expect((clientId.body as ErrorBody).errors[0]).toMatchObject({ code: 'CLIENT_ID_NOT_SUPPORTED', source: { pointer: '/data/id' } });
  });

  it('accepts empty filters and rejects unknown filters with their parameter', async () => {
    await get('/api/v1/admin/specialists?filter[search]=&filter[variant]=&filter[status]=').expect(200);
    await get('/api/v1/admin/contributors?filter[search]=&filter[variant]=&filter[specialist]=&filter[unassigned]=&filter[status]=').expect(200);
    const invalid = await get('/api/v1/admin/contributors?filter[bogus]=1').expect(400);
    expect((invalid.body as ErrorBody).errors[0]).toMatchObject({
      code: 'UNSUPPORTED_QUERY_PARAMETER', source: { parameter: 'filter[bogus]' },
    });
    const boolean = await get('/api/v1/admin/contributors?filter[unassigned]=1').expect(422);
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
    const detail = await get(`/api/v1/admin/specialists/${specialist.id}`).expect(200);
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
    const summaryResponse = await get('/api/v1/admin/analytics/summary').expect(200);
    expect(summaryResponse.body.data).toMatchObject({ type: 'analytics-summaries', id: 'current' });
    const summary = summaryResponse.body.data.attributes;
    const category = (await get('/api/v1/admin/analytics/by-category').expect(200)).body.data as Resource<{ contributions: number; validatedTakes: number }>[];
    const variant = (await get('/api/v1/admin/analytics/by-variant').expect(200)).body.data as Resource<{ contributions: number }>[];
    const weekly = (await get('/api/v1/admin/analytics/weekly?filter[weeks]=12').expect(200)).body.data as Resource<{ received: number; validated: number; weekStart: string }>[];
    expect(category.reduce((sum, row) => sum + row.attributes.contributions, 0) * 3).toBe(summary.takes);
    expect(category.reduce((sum, row) => sum + row.attributes.validatedTakes, 0)).toBe(summary.validatedTakes);
    expect(variant.reduce((sum, row) => sum + row.attributes.contributions, 0)).toBe(summary.contributions);
    expect(weekly.reduce((sum, row) => sum + row.attributes.received, 0)).toBe(summary.takes);
    expect(weekly.reduce((sum, row) => sum + row.attributes.validated, 0)).toBe(summary.validatedTakes);
    expect(summary.validatedTakes + summary.rejectedTakes + summary.pendingReview).toBe(summary.takes);
    expect(weekly.every((row) => row.type === 'weekly-stats' && row.id === row.attributes.weekStart.slice(0, 10))).toBe(true);
    const workload = (await get('/api/v1/admin/analytics/by-specialist').expect(200)).body.data as Resource<unknown>[];
    for (const item of workload) expect(item.relationships?.specialist?.data).toEqual(identifier('specialists', item.id));
  });

  it('validates weekly range and preserves CORS and the disabled Express powered-by header', async () => {
    for (const weeks of ['0', '53', 'abc']) await get(`/api/v1/admin/analytics/weekly?filter[weeks]=${weeks}`).expect(422);
    expect((await get('/api/v1/admin/analytics/weekly?filter[weeks]=4').expect(200)).body.data).toHaveLength(4);
    const allowed = await get('/api/v1/admin/variants').set('Origin', 'http://localhost:5173').expect(200);
    expect(allowed.headers['x-powered-by']).toBeUndefined();
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const denied = await get('/api/v1/admin/variants').set('Origin', 'http://evil.example').expect(200);
    expect(denied.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });
  describe('phones', () => {
    const path = `/api/v1/admin/users/${missing}/phones`;
    const device = { type: 'devices', id: randomUUID(), attributes: { status: 'ACTIVE' } };
    const release = (attributes: object) => http().patch('/api/v1/admin/phones/' + device.id)
      .set('Content-Type', JSON_API).set('Accept', JSON_API)
      .send(JSON.stringify({ data: { ...device, attributes: { status: 'RELEASED', ...attributes } } }));
    afterEach(() => { vi.restoreAllMocks(); });

    it('lists and releases a stolen phone with a trimmed note', async () => {
      const updated = { ...device, attributes: { status: 'RELEASED', uploadsUntil: null } };
      const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ data: [device] }))
        .mockResolvedValueOnce(Response.json({ data: updated }));
      expect((await get(path).expect(200)).body).toMatchObject({ data: [device], meta: { total: 1 }, links: { self: path } });
      expect((await release({ releaseNote: '  Robado  ', keepUploads: false }).expect(200)).body.data).toEqual(updated);
      expect(JSON.parse(fetch.mock.calls[1][1]?.body as string).data.attributes).toEqual({
        status: 'RELEASED', releaseNote: 'Robado', keepUploads: false,
      });
    });

    it('blocks invalid input and non-admins before contacting identity', async () => {
      const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error());
      await get('/api/v1/admin/users/bad/phones').expect(404);
      await get(path).set('Authorization', 'Bearer contributor-fixture').expect(403);
      await release({ releaseNote: 'lost' }).set('Authorization', 'Bearer contributor-fixture').expect(403);
      for (const attributes of [{}, { releaseNote: ' ab ' }, { releaseNote: 'a'.repeat(501) },
        { releaseNote: 'lost', keepUploads: 'false' }, { releaseNote: 'lost', keepUploads: null }]) {
        await release(attributes).expect(422);
      }
      expect(fetch).not.toHaveBeenCalled();
    });

    it.each([[409, 'INVALID_STATE_TRANSITION'], [404, 'RESOURCE_NOT_FOUND'], [422, 'INVALID_VALUE']] as const)(
      'preserves identity errors (%s)', async (status, code) => {
        const errors = [{ status: String(status), code, title: code, detail: code, source: { pointer: '/data/attributes/releaseNote' } }];
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ errors }, { status }));
        expect((await release({ releaseNote: 'lost' }).expect(status)).body.errors).toEqual(errors);
      });

    it('reports identity outages', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error());
      expect((await get(path).expect(503)).body.errors[0].code).toBe('SERVICE_UNAVAILABLE');
    });
  });
});
