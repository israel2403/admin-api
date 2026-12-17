import { Body, Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { contributorLinks, contributorResource, createAttributes, EmptyQuery, listDocument, readQuery, specialistResource } from '../common/jsonapi.js';
import { ParseUuidPipe } from '../common/parse-uuid.pipe.js';
import { CreateSpecialistDto } from './dto/create-specialist.dto.js';
import { SpecialistQueryDto } from './dto/specialist-query.dto.js';
import { SpecialistsService } from './specialists.service.js';

@Controller('specialists')
export class SpecialistsController {
  constructor(private readonly service: SpecialistsService) {}

  @Get()
  list(@Req() request: Request) {
    const { filters } = readQuery(request.originalUrl, SpecialistQueryDto, {
      'filter[search]': 'search', 'filter[variant]': 'variant', 'filter[status]': 'status',
    });
    return listDocument(this.service.list(filters).map((item) => specialistResource(item)), request.originalUrl);
  }

  @Get(':id')
  detail(@Param('id', ParseUuidPipe) id: string, @Req() request: Request) {
    const { include } = readQuery(request.originalUrl, EmptyQuery, {}, 'contributors');
    const { contributors, ...specialist } = this.service.detail(id);
    return { data: specialistResource(specialist, contributors), ...(include && { included: contributors.map(contributorResource) }) };
  }

  @Post()
  @HttpCode(201)
  create(@Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    const result = this.service.create(createAttributes(body, 'specialists', CreateSpecialistDto));
    response.location(`/api/v1/specialists/${result.id}`);
    return { data: specialistResource(result) };
  }

  @Post(':id/relationships/contributors')
  @HttpCode(204)
  bulkAssign(@Param('id', ParseUuidPipe) id: string, @Body() body: unknown): void {
    this.service.bulkAssign(id, contributorLinks(body));
  }
}
