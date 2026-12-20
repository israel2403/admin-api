import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { isLatestRequest } from '../releases/route.js';
import type { Request, Response } from 'express';
import { ApiException } from '../common/api-error.js';
import { CONFIG, type AdminConfig } from './config.js';

export interface Claims { sub?: string; roles?: unknown; exp?: number }
export type TokenVerifier = (token: string) => Promise<Claims>;
export const TOKEN_VERIFIER = Symbol('TokenVerifier');
interface JoseModule {
  createRemoteJWKSet(uri: URL): unknown;
  jwtVerify(token: string, keys: unknown, options: object): Promise<{ payload: Claims }>;
}
export function verifier(config: AdminConfig): TokenVerifier {
  const moduleName = 'jose';
  let verify: Promise<TokenVerifier> | undefined;
  return async (token) => {
    verify ??= (async () => {
      const jose = await import(moduleName) as JoseModule;
      const jwks = jose.createRemoteJWKSet(new URL(config.jwksUri));
      return async (value) => (await jose.jwtVerify(value, jwks, {
        algorithms: ['ES384'], issuer: 'nahuatl-corpus', audience: 'nahuatl-corpus', requiredClaims: ['sub','exp'],
      })).payload;
    })();
    return (await verify)(token);
  };
}

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(TOKEN_VERIFIER) private readonly verify: TokenVerifier) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request & { adminId: string }>();
    if (isLatestRequest(request) || (request.method === 'GET' && request.path === '/api/v1/admin/health')) return true;
    const response = context.switchToHttp().getResponse<Response>();
    let claims: Claims;
    try {
      const token = /^Bearer ([^\s]+)$/i.exec(request.get('Authorization') ?? '')?.[1];
      if (!token) throw new Error();
      claims = await this.verify(token);
      if (!claims.sub || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(claims.sub) ||
          typeof claims.exp !== 'number' || claims.exp <= Date.now()/1000) throw new Error();
    } catch {
      response.setHeader('WWW-Authenticate','Bearer');
      throw ApiException.failure('AUTHENTICATION_REQUIRED');
    }
    if (!Array.isArray(claims.roles) || !claims.roles.includes('ADMIN')) throw ApiException.failure('INSUFFICIENT_ROLE');
    request.adminId = claims.sub;
    return true;
  }
}

@Injectable()
export class IdentityRegistration {
  constructor(@Inject(CONFIG) private readonly config: AdminConfig) {}
  async register(input: { name: string; email: string; password: string }, role: 'SPECIALIST' | 'CONTRIBUTOR', authorization: string) {
    let response: globalThis.Response;
    try {
      response = await fetch(new URL('/api/v1/users',this.config.identityUrl), {
        method: 'POST', headers: { Accept: 'application/vnd.api+json', 'Content-Type': 'application/vnd.api+json', Authorization: authorization },
        body: JSON.stringify({ data: { type: 'users', attributes: { fullname: input.name, email: input.email, password: input.password, roles: [role] } } }),
        signal: AbortSignal.timeout(10000),
      });
    } catch { throw ApiException.failure('SERVICE_UNAVAILABLE'); }
    const document = await response.json() as { data?: { id?: string }; errors?: import('../common/api-error.js').ApiErrorItem[] };
    if (!response.ok) {
      if (Array.isArray(document.errors) && document.errors.length) throw new ApiException(document.errors,response.status);
      throw ApiException.failure('SERVICE_UNAVAILABLE');
    }
    if (response.status !== 201 || typeof document.data?.id !== 'string') throw ApiException.failure('INTERNAL_ERROR');
    return { id: document.data.id, document };
  }
}
