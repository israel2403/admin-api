import { Body, Controller, Get, Header, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ApiException } from '../common/api-error.js';
import { createAttributes, EmptyQuery, listDocument, readQuery, resource } from '../common/jsonapi.js';
import { ParseUuidPipe } from '../common/parse-uuid.pipe.js';
import { CONFIG, type AdminConfig } from '../data/config.js';
import { RELEASES, type Release, type ReleaseRepository } from './release.repository.js';
import { publication, Withdrawal } from './release.dto.js';
import { LATEST_PATH } from './route.js';

function adminResource({ id, ...attributes }: Release) {
  return resource('app-releases', id, attributes);
}

@Controller()
export class ReleasesController {
  constructor(
    @Inject(RELEASES) private readonly releases: ReleaseRepository,
    @Inject(CONFIG) private readonly config: AdminConfig,
  ) {}

  @Get(LATEST_PATH)
  @Header('Cache-Control', 'public, max-age=300')
  async latest(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    const row = await this.releases.latest();
    if (!row) throw ApiException.failure('RESOURCE_NOT_FOUND');
    const { id, versionCode, versionName, minVersionCode, sha256, size, downloadUrl, notes } = row;
    return {
      data: resource('app-releases', id, {
        versionCode,
        versionName,
        minVersionCode,
        sha256,
        size,
        downloadUrl,
        notes,
      }),
    };
  }

  @Get('app-releases')
  async list(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument((await this.releases.list()).map(adminResource), request.originalUrl);
  }

  @Post('app-releases')
  async publish(@Body() body: unknown, @Req() request: Request & { adminId: string }) {
    const row = await this.releases.publish(publication(body, this.config.downloadHost), request.adminId);
    if (!row)
      throw ApiException.failure('VERSION_CONFLICT', 'La versión debe superar todas las anteriores.', {
        pointer: '/data/attributes/versionCode',
      });
    return { data: adminResource(row) };
  }

  @Patch('app-releases/:id')
  async withdraw(@Param('id', ParseUuidPipe) id: string, @Body() body: unknown) {
    const document =
      body && typeof body === 'object' && Object.hasOwn(body, 'withdrawn')
        ? { data: { type: 'app-releases', id, attributes: body } }
        : body;
    createAttributes(document, 'app-releases', Withdrawal, id);
    const row = await this.releases.withdraw(id);
    if (!row) throw ApiException.failure('RESOURCE_NOT_FOUND');
    return { data: adminResource(row) };
  }
}
