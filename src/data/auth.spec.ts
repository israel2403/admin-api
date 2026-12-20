import 'reflect-metadata';
import { createRequire } from 'node:module';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { AdminGuard, IdentityRegistration, verifier, type Claims } from './auth.js';
import { configuration } from './config.js';

const keys = generateKeyPairSync('ec',{namedCurve:'secp384r1'});
const subject = 'c1268c48-b41d-4be9-bafe-d694fefa7315';
function token(roles: string[], expiry = Date.now()/1000+60, audience = 'nahuatl-corpus') {
  const header = Buffer.from(JSON.stringify({alg:'ES384',kid:'fixture-key'})).toString('base64url');
  const payload = Buffer.from(JSON.stringify({sub:subject,roles,exp:expiry,iss:'nahuatl-corpus',aud:audience})).toString('base64url');
  const body = header+'.'+payload;
  return body+'.'+sign('sha384',Buffer.from(body),{key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
}
const guard = new AdminGuard(async (value) => {
  const [header,payload,signature] = value.split('.');
  if (!verify('sha384',Buffer.from(header+'.'+payload),{key:keys.publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64url'))) throw new Error('Invalid token');
  return JSON.parse(Buffer.from(payload,'base64url').toString()) as Claims;
});
function context(value?: string,path='/api/v1/admin/variants') {
  const setHeader = vi.fn();
  const request = { method:'GET',path,get:() => value };
  return { setHeader, context: { switchToHttp:() => ({getRequest:() => request,getResponse:() => ({setHeader})}) } as unknown as ExecutionContext };
}
describe('Admin authorization', () => {
  it('accepts signed ADMIN, rejects non-admin and expired tokens, and permits health',async () => {
    expect(await guard.canActivate(context('Bearer '+token(['ADMIN'])).context)).toBe(true);
    await expect(guard.canActivate(context('Bearer '+token(['SPECIALIST'])).context)).rejects.toMatchObject({status:403});
    const expired = context('Bearer '+token(['ADMIN'],1));
    await expect(guard.canActivate(expired.context)).rejects.toMatchObject({status:401});
    expect(expired.setHeader).toHaveBeenCalledWith('WWW-Authenticate','Bearer');
    await expect(guard.canActivate(context().context)).rejects.toMatchObject({status:401});
    expect(await guard.canActivate(context(undefined,'/api/v1/admin/health').context)).toBe(true);
  });
  it('fails fast naming the missing config without including values',() => {
    expect(() => configuration({})).toThrow('IDENTITY_URL');
    expect(() => configuration({APP_DOWNLOAD_HOST:'api.invalid',IDENTITY_URL:'http://identity.invalid',IDENTITY_JWKS_URI:'http://identity.invalid/jwks'})).toThrow('PGHOST');
  });
  it('forwards registration credentials and the caller bearer only to identity',async () => {
    const fetch = vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({data:{type:'users',id:subject}}),{status:201}));
    try {
      const registration = new IdentityRegistration({source:'memory',downloadHost:'api.invalid',identityUrl:'http://identity.invalid',jwksUri:'http://identity.invalid/jwks'});
      const value = await registration.register({name:'Fixture',email:'fixture@example.invalid',password:'fixture-password'},'SPECIALIST','Bearer fixture');
      expect(value.id).toBe(subject);
      const [url, request] = fetch.mock.calls[0];
      expect(url instanceof URL ? url.href : url).toBe('http://identity.invalid/api/v1/users');
      expect(request?.headers).toMatchObject({Authorization:'Bearer fixture'});
      expect(typeof request?.body === 'string' && JSON.parse(request.body)).toEqual({data:{type:'users',attributes:{fullname:'Fixture',email:'fixture@example.invalid',password:'fixture-password',roles:['SPECIALIST']}}});
    } finally { fetch.mockRestore(); }
  });
});


let joseInstalled = true;
try { createRequire(import.meta.url).resolve('jose'); } catch { joseInstalled = false; }
it.skipIf(!joseInstalled)('verifies ES384, issuer, audience and expiry through the cached remote JWKS', async () => {
  const jwk = { ...keys.publicKey.export({format:'jwk'}), kid:'fixture-key', alg:'ES384', use:'sig' };
  const fetch = vi.spyOn(globalThis,'fetch').mockImplementation(async () =>
    new Response(JSON.stringify({keys:[jwk]}),{status:200,headers:{'Content-Type':'application/json'}}));
  try {
    const check = verifier({source:'memory',downloadHost:'api.invalid',identityUrl:'http://identity.invalid',jwksUri:'http://identity.invalid/jwks'});
    expect((await check(token(['ADMIN']))).roles).toEqual(['ADMIN']);
    await expect(check(token(['ADMIN'],1))).rejects.toThrow();
    await expect(check(token(['ADMIN'],Date.now()/1000+60,'wrong-audience'))).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally { fetch.mockRestore(); }
});
