import { randomUUID } from 'node:crypto';
import { LATEST_PATH, isLatestRequest } from '../releases/route.js';
import { RequestMethod, Logger, StreamableFile, type INestApplication, type NestInterceptor } from '@nestjs/common';
import { ExpressAdapter } from '@nestjs/platform-express';
import express, { type NextFunction, type Request, type Response } from 'express';
import { map } from 'rxjs';
import { ApiException, errorItem } from './api-error.js';
import { sendErrors } from './api-exception.filter.js';
import { checkAccept, checkContentType, JSON_API } from './jsonapi-media.js';

const log = new Logger('Request');

export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1/admin', { exclude: [{ path: LATEST_PATH, method: RequestMethod.GET }] });
  const adapter = app.getHttpAdapter() as ExpressAdapter;
  adapter.disable('x-powered-by');
  app.use((request: Request, response: Response, next: NextFunction) => {
    const incoming = request.get('X-Request-Id');
    const id = incoming && /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    response.setHeader('X-Request-Id', id);
    response.setHeader('Cache-Control', 'no-store');
    response.vary('Accept');
    response.on('finish', () => log.log(`HTTP request completed status=${response.statusCode} request.id=${id}`));
    next();
  });
  // Nest's own 404 only covers the api/v1 prefix; Express would answer anything else with HTML.
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (isLatestRequest(request) || request.path === '/api/v1/admin' || request.path.startsWith('/api/v1/admin/')) { next(); return; }
    sendErrors(response, 404, [errorItem('RESOURCE_NOT_FOUND')]);
  });
  app.enableCors({ origin: process.env.CORS_ORIGIN ?? 'http://localhost:5173' });
  const parser = express.json({ type: () => true, strict: false });
  app.use((request: Request, response: Response, next: NextFunction) => {
    const hasBody = Boolean(request.get('transfer-encoding') || Number(request.get('content-length')) > 0);
    const writes = ['POST', 'PUT', 'PATCH'].includes(request.method);
    try {
      if (hasBody || writes) checkContentType(request.get('content-type'));
      checkAccept(request.get('accept'));
    } catch (failure) {
      if (failure instanceof ApiException) sendErrors(response, failure.getStatus(), failure.errors);
      else sendErrors(response, 500, [errorItem('INTERNAL_ERROR')]);
      return;
    }
    if (!hasBody) { next(); return; }
    parser(request, response, (failure?: unknown) => {
      if (!failure) { next(); return; }
      const tooLarge = typeof failure === 'object' && failure !== null && 'type' in failure && failure.type === 'entity.too.large';
      const error = errorItem(tooLarge ? 'REQUEST_TOO_LARGE' : 'MALFORMED_JSON');
      sendErrors(response, Number(error.status), [error]);
    });
  });

  // Express's res.json() adds a charset parameter. Deliver UTF-8 bytes with the exact media type.
  const serializer: NestInterceptor = {
    intercept(_context, next) {
      return next.handle().pipe(map((value: unknown) => value === undefined ? undefined :
        new StreamableFile(Buffer.from(JSON.stringify(value)), { type: JSON_API })));
    },
  };
  app.useGlobalInterceptors(serializer);
}
