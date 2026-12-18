import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { contributorResource, createAttributes, identifier, listDocument, readQuery, specialistLink, specialistResource } from '../common/jsonapi.js';
import { ParseUuidPipe } from '../common/parse-uuid.pipe.js';
import { SpecialistsService } from '../specialists/specialists.service.js';
import { ContributorQueryDto } from './dto/contributor-query.dto.js';
import { CreateContributorDto } from './dto/create-contributor.dto.js';
import { IdentityRegistration } from '../data/auth.js';
import { ContributorsService } from './contributors.service.js';

@Controller('contributors')
export class ContributorsController {
  constructor(private readonly service: ContributorsService, private readonly specialists: SpecialistsService, private readonly identity: IdentityRegistration) {}

  @Get()
  async list(@Req() request: Request) {
    const { filters, include } = readQuery(request.originalUrl, ContributorQueryDto, {
      'filter[search]': 'search', 'filter[variant]': 'variant', 'filter[specialist]': 'specialistId',
      'filter[unassigned]': 'unassigned', 'filter[status]': 'status',
    }, 'specialist');
    const contributors = await this.service.list(filters);
    const ids = new Set(contributors.flatMap((item) => item.specialistId ? [item.specialistId] : []));
    const included = include ? (await this.specialists.list({})).filter((item) => ids.has(item.id)).map((item) => specialistResource(item)) : undefined;
    return listDocument(contributors.map(contributorResource), request.originalUrl, included);
  }

  @Post()
  @HttpCode(201)
  async create(@Req() request: Request, @Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    const input = createAttributes(body, 'contributors', CreateContributorDto);
    const registration = await this.identity.register(input,'CONTRIBUTOR',request.get('Authorization') ?? '');
    const result = await this.service.create(input,registration.id);
    response.location(`/api/v1/admin/contributors/${result.id}`);
    return registration.document;
  }

  @Patch(':id/relationships/specialist')
  async assign(@Param('id', ParseUuidPipe) id: string, @Body() body: unknown) {
    const specialistId = specialistLink(body);
    if (specialistId === null) {
      await this.service.unassign(id);
      return { data: null };
    }
    await this.service.assign(id, specialistId);
    return { data: identifier('specialists', specialistId) };
  }
}
