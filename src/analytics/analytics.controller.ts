import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';
import { EmptyQuery, identifier, listDocument, readQuery, resource } from '../common/jsonapi.js';
import { AnalyticsService } from './analytics.service.js';
import { WeeklyQueryDto } from './dto/weekly-query.dto.js';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly service: AnalyticsService) {}

  @Get('summary')
  async summary(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return { data: resource('analytics-summaries', 'current', await this.service.summary()) };
  }

  @Get('by-category')
  async byCategory(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument((await this.service.byCategory()).data.map(({ code, ...attributes }) =>
      resource('category-stats', code, attributes)), request.originalUrl);
  }

  @Get('by-variant')
  async byVariant(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument((await this.service.byVariant()).data.map(({ code, ...attributes }) =>
      resource('variant-stats', code, attributes)), request.originalUrl);
  }

  @Get('weekly')
  async weekly(@Req() request: Request) {
    const { filters } = readQuery(request.originalUrl, WeeklyQueryDto, { 'filter[weeks]': 'weeks' });
    return listDocument((await this.service.weekly(filters.weeks ?? 8)).data.map((attributes) =>
      resource('weekly-stats', attributes.weekStart.slice(0, 10), attributes)), request.originalUrl);
  }

  @Get('by-specialist')
  async bySpecialist(@Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument((await this.service.bySpecialist()).data.map(({ id, ...attributes }) =>
      resource('specialist-workloads', id, attributes, { specialist: { data: identifier('specialists', id) } })), request.originalUrl);
  }
}
