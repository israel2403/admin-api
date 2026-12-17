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
  RESOURCE_NOT_FOUND: [404, 'Resource not found'],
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
    super(errors[0].detail, status ?? Number(errors[0].status));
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
