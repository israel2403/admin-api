import type { Type } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import { ApiException, errorItem, type ApiErrorItem } from './api-error.js';
import type { ContributorView } from '../contributors/contributor.js';
import type { SpecialistView } from '../specialists/specialist.js';

export type Identifier = { type: string; id: string };
type Relationship = { data?: Identifier | Identifier[] | null; links?: { related?: string; self?: string } };

export function identifier(type: string, id: string): Identifier { return { type, id }; }
export function resource<T extends object>(type: string, id: string, attributes: T, relationships?: Record<string, Relationship>) {
  return { type, id, attributes, ...(relationships && { relationships }) };
}
export function listDocument<T>(data: T[], self: string, included?: unknown[]) {
  return { data, meta: { total: data.length }, links: { self }, ...(included !== undefined && { included }) };
}
export function specialistResource(specialist: SpecialistView, contributors?: ContributorView[]) {
  const { id, ...attributes } = specialist;
  return resource('specialists', id, attributes, {
    contributors: {
      links: { related: `/api/v1/admin/contributors?filter%5Bspecialist%5D=${id}` },
      ...(contributors !== undefined && { data: contributors.map((c) => identifier('contributors', c.id)) }),
    },
  });
}
export function contributorResource(contributor: ContributorView) {
  const { id, specialistId, ...attributes } = contributor;
  return resource('contributors', id, attributes, {
    specialist: {
      data: specialistId ? identifier('specialists', specialistId) : null,
      links: { self: `/api/v1/admin/contributors/${id}/relationships/specialist` },
    },
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function requiredObject(value: unknown, pointer: string): Record<string, unknown> {
  if (!isObject(value)) throw ApiException.failure('INVALID_DOCUMENT', 'Documento JSON:API inválido.', { pointer });
  return value;
}
function documentData(body: unknown): unknown {
  const doc = requiredObject(body, '');
  if (!Object.hasOwn(doc, 'data') || Object.hasOwn(doc, 'errors')) {
    throw ApiException.failure('INVALID_DOCUMENT', 'El documento debe contener data.', { pointer: '' });
  }
  if (Object.hasOwn(doc, 'included') && (!Array.isArray(doc.included) || doc.included.length > 0)) {
    throw ApiException.failure('INVALID_DOCUMENT', 'No se pueden escribir recursos incluidos.', { pointer: '/included' });
  }
  for (const key of ['meta', 'links', 'jsonapi']) {
    if (Object.hasOwn(doc, key)) requiredObject(doc[key], '/' + key);
  }
  return doc.data;
}
function checkType(data: Record<string, unknown>, type: string, pointer: string) {
  if (typeof data.type !== 'string') {
    throw ApiException.failure('INVALID_DOCUMENT', 'El recurso requiere un tipo.', { pointer: `${pointer}/type` });
  }
  if (data.type !== type) {
    throw ApiException.failure('RESOURCE_TYPE_CONFLICT', `El tipo debe ser ${type}.`, { pointer: `${pointer}/type` });
  }
}
const escapePointer = (part: string) => part.replaceAll('~', '~0').replaceAll('/', '~1');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateDto<T extends object>(metatype: Type<T>, fields: Record<string, unknown>) {
  const value = plainToInstance(metatype, fields);
  const errors = validateSync(value, { whitelist: true, forbidNonWhitelisted: true, forbidUnknownValues: metatype !== EmptyQuery, validationError: { target: false, value: false } });
  return { value, errors };
}
function bodyError(error: ValidationError, fields: Record<string, unknown>): ApiErrorItem {
  const constraints = error.constraints ?? {};
  const field = error.property;
  const code = 'whitelistValidation' in constraints ? 'UNSUPPORTED_FIELD' :
    fields[field] === undefined || fields[field] === null ? 'REQUIRED_FIELD' :
    'isString' in constraints || 'isArray' in constraints ||
      ('isInt' in constraints && typeof fields[field] !== 'number') ||
      (('isEmail' in constraints || 'isIn' in constraints) && typeof fields[field] !== 'string' && !Array.isArray(fields[field]))
      ? 'INVALID_TYPE' :
    'INVALID_VALUE';
  return errorItem(code, code === 'REQUIRED_FIELD' ? 'Campo obligatorio.' :
    code === 'UNSUPPORTED_FIELD' ? 'Campo no permitido.' : 'El valor del campo no es válido.',
  { pointer: '/data/attributes/' + escapePointer(field) });
}

export function createAttributes<T extends object>(body: unknown, type: string, metatype: Type<T>, id?: string): T {
  const data = requiredObject(documentData(body), '/data');
  checkType(data, type, '/data');
  if (id !== undefined && data.id !== id) throw ApiException.failure('RESOURCE_TYPE_CONFLICT', 'Identificador inválido.', { pointer: '/data/id' });
  if (id === undefined && Object.hasOwn(data, 'id')) throw ApiException.failure('CLIENT_ID_NOT_SUPPORTED', 'El servidor genera el identificador.', { pointer: '/data/id' });
  if (Object.hasOwn(data, 'relationships')) throw ApiException.failure('UNSUPPORTED_FIELD', 'Usa el endpoint de relaciones.', { pointer: '/data/relationships' });
  const attributes = requiredObject(data.attributes, '/data/attributes');
  const { value, errors } = validateDto(metatype, attributes);
  if (errors.length) {
    const items = errors.map((error) => bodyError(error, attributes));
    throw new ApiException(items, items.some((item) => item.status === '400') ? 400 : 422);
  }
  return value;
}

function relationshipId(value: unknown, type: string, pointer: string): string {
  const data = requiredObject(value, pointer);
  checkType(data, type, pointer);
  if (typeof data.id !== 'string' || !uuid.test(data.id)) {
    throw ApiException.failure('INVALID_VALUE', 'Identificador inválido.', { pointer: `${pointer}/id` });
  }
  if (Object.hasOwn(data, 'attributes') || Object.hasOwn(data, 'relationships')) {
    throw ApiException.failure('UNSUPPORTED_FIELD', 'La relación solo acepta identificadores.', { pointer });
  }
  return data.id.toLowerCase();
}
export function specialistLink(body: unknown): string | null {
  const data = documentData(body);
  return data === null ? null : relationshipId(data, 'specialists', '/data');
}
export function contributorLinks(body: unknown): string[] {
  const data = documentData(body);
  if (!Array.isArray(data) || data.length === 0) {
    throw ApiException.failure('INVALID_DOCUMENT', 'Selecciona al menos un colaborador.', { pointer: '/data' });
  }
  return data.map((item: unknown, index) => relationshipId(item, 'contributors', `/data/${index}`));
}

/** Read the URL itself so bracketed parameters work independently of Express's query parser. */
export function readQuery<T extends object>(self: string, metatype: Type<T>, mapping: Record<string, string>, allowedInclude?: string) {
  const search = new URLSearchParams(self.split('?').slice(1).join('?'));
  const fields: Record<string, unknown> = {};
  const errors: ApiErrorItem[] = [];
  let include = false;
  for (const key of new Set(search.keys())) {
    const parameter = /^[a-zA-Z0-9_[\].-]{1,64}$/.test(key) ? { parameter: key } : undefined;
    if (!Object.hasOwn(mapping, key) && (key !== 'include' || !allowedInclude)) {
      errors.push(errorItem('UNSUPPORTED_QUERY_PARAMETER', 'Parámetro no admitido.', parameter));
      continue;
    }
    const values = search.getAll(key);
    if (values.length !== 1) {
      errors.push(errorItem('INVALID_VALUE', 'Valor de consulta inválido.', parameter));
      continue;
    }
    if (key === 'include' && values[0] !== allowedInclude && values[0] !== '') {
      errors.push(errorItem('UNSUPPORTED_QUERY_PARAMETER', 'Relación no admitida en include.', parameter));
      continue;
    }
    if (key === 'include') include = values[0] === allowedInclude;
    else fields[mapping[key]] = values[0];
  }
  const validated = validateDto(metatype, fields);
  for (const error of validated.errors) {
    const parameter = Object.keys(mapping).find((key) => mapping[key] === error.property);
    if (parameter) errors.push(errorItem('INVALID_VALUE', 'Valor de consulta inválido.', { parameter }));
  }
  if (errors.length) throw new ApiException(errors, errors.some((item) => item.status === '400') ? 400 : 422);
  return { filters: validated.value, include };
}

// Endpoints without query filters still reject unknown parameters.
export class EmptyQuery {}
