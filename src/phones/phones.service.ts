import { Inject, Injectable } from '@nestjs/common';
import { ApiException, type ApiErrorItem } from '../common/api-error.js';
import { JSON_API } from '../common/jsonapi-media.js';
import { resource } from '../common/jsonapi.js';
import { CONFIG, type AdminConfig } from '../data/config.js';

type Device = { type: 'devices'; id: string; attributes: object };

@Injectable()
export class PhonesService {
  constructor(@Inject(CONFIG) private readonly config: AdminConfig) {}

  async list(userId: string, authorization: string) {
    const data = await this.request(`users/${userId}/devices`, authorization);
    if (!Array.isArray(data)) throw ApiException.failure('SERVICE_UNAVAILABLE');
    return data;
  }

  async release(id: string, authorization: string, releaseNote: string, keepUploads?: boolean) {
    const body = { data: resource('devices', id, { status: 'RELEASED', releaseNote, keepUploads }) };
    const data = await this.request(`devices/${id}`, authorization, body);
    if (!data || Array.isArray(data) || data.id !== id) throw ApiException.failure('SERVICE_UNAVAILABLE');
    return data;
  }

  private async request(path: string, authorization: string, body?: object) {
    let response: Response;
    let document: { data?: Device | Device[]; errors?: ApiErrorItem[] };
    try {
      response = await fetch(new URL('/api/v1/' + path, this.config.identityUrl), {
        method: body ? 'PATCH' : 'GET',
        headers: { Accept: JSON_API, 'Content-Type': JSON_API, Authorization: authorization },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      document = await response.json();
    } catch {
      throw ApiException.failure('SERVICE_UNAVAILABLE');
    }
    if (!response.ok && Array.isArray(document?.errors) && document.errors.length) {
      throw new ApiException(document.errors, response.status);
    }
    if (response.status !== 200) throw ApiException.failure('SERVICE_UNAVAILABLE');
    return document?.data;
  }
}
