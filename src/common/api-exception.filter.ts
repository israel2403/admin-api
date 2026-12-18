import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { ApiException, errorItem, type ApiErrorItem } from './api-error.js';
import { JSON_API } from './jsonapi-media.js';

export function sendErrors(response: Response, status: number, errors: ApiErrorItem[]) {
  if (status === 401) response.setHeader('WWW-Authenticate', 'Bearer');
  response.status(status).setHeader('Content-Type', JSON_API);
  response.end(JSON.stringify({ errors }));
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (exception instanceof ApiException) {
      sendErrors(response, exception.getStatus(), exception.errors);
      return;
    }
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const code = status === 404 ? 'RESOURCE_NOT_FOUND' : status === 400 ? 'INVALID_DOCUMENT' :
      status === 401 ? 'AUTHENTICATION_REQUIRED' : status === 403 ? 'INSUFFICIENT_ROLE' :
      status === 503 ? 'SERVICE_UNAVAILABLE' : status === 405 ? 'METHOD_NOT_ALLOWED' : status === 413 ? 'REQUEST_TOO_LARGE' :
      status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : status === 406 ? 'NOT_ACCEPTABLE' : 'INTERNAL_ERROR';
    if (code === 'INTERNAL_ERROR') this.logger.error('Unhandled API failure');
    const item = errorItem(code);
    sendErrors(response, Number(item.status), [item]);
  }
}
