import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';
import { EmptyQuery, listDocument, readQuery, resource } from '../common/jsonapi.js';
import { CATEGORIES, VARIANTS } from './catalog.js';

@Controller()
export class CatalogController {
  @Get('variants')
  variants(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument(VARIANTS.map(({ code, label, region }) => resource('variants', code, { label, region })), request.originalUrl);
  }

  @Get('categories')
  categories(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument(CATEGORIES.map(({ code, label }) => resource('categories', code, { label })), request.originalUrl);
  }
}
