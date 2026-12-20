import { JSON_API } from '../common/jsonapi-media.js';
import { PhonesService } from './phones.service.js';

const service = new PhonesService({ source: 'memory', identityUrl: 'https://identity.invalid', jwksUri: '', downloadHost: 'api.invalid' });
const device = { type: 'devices', id: 'phone', attributes: { status: 'RELEASED', uploadsUntil: null } };

describe('PhonesService', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('lists devices with the admin credentials', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [device] }));
    expect(await service.list('user', 'Bearer test')).toEqual([device]);
    expect(fetch).toHaveBeenCalledWith(new URL('https://identity.invalid/api/v1/users/user/devices'), expect.objectContaining({
      method: 'GET', signal: expect.any(AbortSignal),
      headers: { Accept: JSON_API, 'Content-Type': JSON_API, Authorization: 'Bearer test' },
    }));
  });

  it.each([undefined, true, false])('forwards keepUploads=%s', async (keepUploads) => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: device }));
    expect(await service.release('phone', 'Bearer test', 'lost', keepUploads)).toEqual(device);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toEqual(new URL('https://identity.invalid/api/v1/devices/phone'));
    expect(options?.method).toBe('PATCH');
    expect(JSON.parse(options?.body as string)).toStrictEqual({ data: {
      type: 'devices', id: 'phone', attributes: { status: 'RELEASED', releaseNote: 'lost', ...(keepUploads !== undefined && { keepUploads }) },
    } });
  });
});
