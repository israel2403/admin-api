import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';
import { EmptyQuery, identifier, listDocument, readQuery, resource } from '../common/jsonapi.js';
import { AnalyticsService } from './analytics.service.js';
import { WeeklyQueryDto } from './dto/weekly-query.dto.js';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly service: AnalyticsService) {}

  @Get('summary')
  summary(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return { data: resource('analytics-summaries', 'current', this.service.summary()) };
  }

  @Get('by-category')
  byCategory(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument(this.service.byCategory().data.map(({ code, ...attributes }) =>
      resource('category-stats', code, attributes)), request.originalUrl);
  }

  @Get('by-variant')
  byVariant(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument(this.service.byVariant().data.map(({ code, ...attributes }) =>
      resource('variant-stats', code, attributes)), request.originalUrl);
  }

  @Get('weekly')
  weekly(@Req() request: Request) {
    const { filters } = readQuery(request.originalUrl, WeeklyQueryDto, { 'filter[weeks]': 'weeks' });
    return listDocument(this.service.weekly(filters.weeks ?? 8).data.map((attributes) =>
      resource('weekly-stats', attributes.weekStart.slice(0, 10), attributes)), request.originalUrl);
  }

  @Get('by-specialist')
  bySpecialist(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument(this.service.bySpecialist().data.map(({ id, ...attributes }) =>
      resource('specialist-workloads', id, attributes, { specialist: { data: identifier('specialists', id) } })), request.originalUrl);
  }
}
