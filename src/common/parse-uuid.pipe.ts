import { Injectable, PipeTransform } from '@nestjs/common';
import { ApiException } from './api-error.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Path ids are UUIDs. A value that is not a UUID can never name a stored
 * resource, so it is reported as NOT_FOUND (404) rather than a validation error.
 */
@Injectable()
export class ParseUuidPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !UUID.test(value)) {
      throw ApiException.notFound('El identificador no corresponde a ningún recurso.');
    }
    return value.toLowerCase();
  }
}
