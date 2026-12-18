import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { contributorLinks, contributorResource, createAttributes, EmptyQuery, listDocument, readQuery, specialistResource } from '../common/jsonapi.js';
import { ParseUuidPipe } from '../common/parse-uuid.pipe.js';
import { CreateSpecialistDto, SpecialistProfileDto } from './dto/create-specialist.dto.js';
import { SpecialistQueryDto } from './dto/specialist-query.dto.js';
import { IdentityRegistration } from '../data/auth.js';
import { SpecialistsService } from './specialists.service.js';

@Controller('specialists')
export class SpecialistsController {
  constructor(private readonly service: SpecialistsService, private readonly identity: IdentityRegistration) {}

  @Get()
  async list(@Req() request: Request) {
    const { filters } = readQuery(request.originalUrl, SpecialistQueryDto, {
      'filter[search]': 'search', 'filter[variant]': 'variant', 'filter[status]': 'status',
    });
    return listDocument((await this.service.list(filters)).map((item) => specialistResource(item)), request.originalUrl);
  }

  @Get(':id')
  async detail(@Param('id', ParseUuidPipe) id: string, @Req() request: Request) {
    const { include } = readQuery(request.originalUrl, EmptyQuery, {}, 'contributors');
    const { contributors, ...specialist } = await this.service.detail(id);
    return { data: specialistResource(specialist, contributors), ...(include && { included: contributors.map(contributorResource) }) };
  }

  @Post()
  @HttpCode(201)
  async create(@Req() request: Request, @Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    const input = createAttributes(body, 'specialists', CreateSpecialistDto);
    const registration = await this.identity.register(input,'SPECIALIST',request.get('Authorization') ?? '');
    const result = await this.service.create(input,registration.id);
    response.location(`/api/v1/admin/specialists/${result.id}`);
    return registration.document;
  }

  @Patch(':id')
  async patch(@Param('id', ParseUuidPipe) id: string, @Body() body: unknown) {
    const input = createAttributes(body, 'specialists', SpecialistProfileDto, id);
    const { contributors, ...specialist } = await this.service.updateProfile(id, input);
    return { data: specialistResource(specialist, contributors) };
  }

  @Post(':id/relationships/contributors')
  @HttpCode(204)
  async bulkAssign(@Param('id', ParseUuidPipe) id: string, @Body() body: unknown): Promise<void> {
    await this.service.bulkAssign(id, contributorLinks(body));
  }
}
