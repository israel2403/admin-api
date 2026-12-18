import { HttpException } from '@nestjs/common';

const catalog = {
  MALFORMED_JSON: [400, 'Malformed json'],
  INVALID_DOCUMENT: [400, 'Invalid document'],
  INVALID_TYPE: [400, 'Invalid type'],
  UNSUPPORTED_FIELD: [400, 'Unsupported field'],
  UNSUPPORTED_QUERY_PARAMETER: [400, 'Unsupported query parameter'],
  RESOURCE_TYPE_CONFLICT: [409, 'Resource type conflict'],
  EMAIL_ALREADY_REGISTERED: [409, 'Email already registered'],
  INVALID_STATE_TRANSITION: [409, 'Invalid state transition'],
  UNSUPPORTED_MEDIA_TYPE: [415, 'Unsupported media type'],
  NOT_ACCEPTABLE: [406, 'Not acceptable'],
  METHOD_NOT_ALLOWED: [405, 'Method not allowed'],
  REQUEST_TOO_LARGE: [413, 'Request too large'],
  REQUIRED_FIELD: [422, 'Required field'],
  INVALID_VALUE: [422, 'Invalid value'],
  CLIENT_ID_NOT_SUPPORTED: [403, 'Client id not supported'],
  AUTHENTICATION_REQUIRED: [401, 'Authentication required'],
  INSUFFICIENT_ROLE: [403, 'Insufficient role'],
  SERVICE_UNAVAILABLE: [503, 'Service unavailable'],
  RESOURCE_NOT_FOUND: [404, 'Resource not found'],
  DIGEST_REQUIRED: [400, 'Digest required'],
  RESOURCE_ALREADY_EXISTS: [409, 'Resource already exists'],
  VERSION_CONFLICT: [409, 'Version conflict'],
  DUPLICATE_EXPRESSION: [422, 'Expression already recorded'],
  UNKNOWN_CATEGORY: [422, 'Unknown category'],
  UNKNOWN_VARIANT: [422, 'Unknown variant'],
  TAKES_INCOMPLETE: [422, 'Takes incomplete'],
  DUPLICATE_TAKE: [422, 'Duplicate take'],
  DIGEST_MISMATCH: [422, 'Digest mismatch'],
  AUDIO_FORMAT_UNSUPPORTED: [422, 'Audio format unsupported'],
  AUDIO_TOO_SHORT: [422, 'Audio too short'],
  AUDIO_TOO_LONG: [422, 'Audio too long'],
  AUDIO_SILENT: [422, 'Audio silent'],
  AUDIO_CORRUPT: [422, 'Audio corrupt'],
  INVALID_CREDENTIALS: [401, 'Invalid credentials'],
  INVALID_REFRESH_TOKEN: [401, 'Invalid refresh token'],
  ACCOUNT_DISABLED: [403, 'Account disabled'],
  ROLE_ASSIGNMENT_FORBIDDEN: [403, 'Role assignment forbidden'],
  TOO_MANY_REQUESTS: [429, 'Too many requests'],
  TOO_MANY_LOGIN_ATTEMPTS: [429, 'Too many login attempts'],
  INTERNAL_ERROR: [500, 'Internal server error'],
} as const;

export type ApiErrorCode = keyof typeof catalog;
export type ErrorSource = { pointer: string } | { parameter: string };
export type ApiErrorItem = {
  status: string; code: ApiErrorCode; title: string; detail: string; source?: ErrorSource;
};

export function errorItem(code: ApiErrorCode, detail?: string, source?: ErrorSource): ApiErrorItem {
  const [status, title] = catalog[code];
  return { status: String(status), code, title, detail: detail ?? title + '.', ...(source && { source }) };
}

export class ApiException extends HttpException {
  readonly errors: ApiErrorItem[];

  constructor(errors: ApiErrorItem[], status?: number) {
    super(errors[0].detail ?? errors[0].title, status ?? Number(errors[0].status));
    this.errors = errors;
  }

  static failure(code: ApiErrorCode, detail?: string, source?: ErrorSource) {
    return new ApiException([errorItem(code, detail, source)]);
  }

  static notFound(message: string, source?: ErrorSource) {
    return ApiException.failure('RESOURCE_NOT_FOUND', message, source);
  }

  static conflict(message: string, source?: ErrorSource) {
    return ApiException.failure('INVALID_STATE_TRANSITION', message, source);
  }

  static duplicateEmail() {
    return ApiException.failure('EMAIL_ALREADY_REGISTERED', 'Ya existe una cuenta con ese correo.', { pointer: '/data/attributes/email' });
  }
}
