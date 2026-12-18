import { Controller, Get, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import { EmptyQuery, listDocument, readQuery, resource } from '../common/jsonapi.js';
import { DATABASE, type SqlDatabase } from '../data/database.js';
import { CATEGORIES, VARIANTS, type VariantRef, type CategoryRef } from './catalog.js';

@Controller()
export class CatalogController {
  constructor(@Inject(DATABASE) private readonly db: SqlDatabase | null) {}
  @Get('variants')
  async variants(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument((this.db ? await this.db.query<VariantRef>('SELECT code,label,region FROM admin.variants ORDER BY sort_order') : VARIANTS).map(({ code, label, region }) => resource('variants', code, { label, region })), request.originalUrl);
  }

  @Get('categories')
  async categories(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument((this.db ? await this.db.query<CategoryRef>('SELECT code,label FROM admin.categories ORDER BY sort_order') : CATEGORIES).map(({ code, label }) => resource('categories', code, { label })), request.originalUrl);
  }
}
