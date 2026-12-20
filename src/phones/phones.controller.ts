import { Body, Controller, Get, Param, Patch, Req } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Equals, IsBoolean, IsString, Length, ValidateIf } from 'class-validator';
import type { Request } from 'express';
import { createAttributes, EmptyQuery, listDocument, readQuery } from '../common/jsonapi.js';
import { ParseUuidPipe } from '../common/parse-uuid.pipe.js';
import { PhonesService } from './phones.service.js';

class ReleasePhoneDto {
  @Equals('RELEASED')
  status!: 'RELEASED';

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(3, 500)
  releaseNote!: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  keepUploads?: boolean;
}

@Controller()
export class PhonesController {
  constructor(private readonly phones: PhonesService) {}

  @Get('users/:userId/phones')
  async list(@Param('userId', ParseUuidPipe) userId: string, @Req() request: Request) {
    readQuery(request.originalUrl, EmptyQuery, {});
    return listDocument(await this.phones.list(userId, request.get('Authorization') ?? ''), request.originalUrl);
  }

  @Patch('phones/:id')
  async release(@Param('id', ParseUuidPipe) id: string, @Req() request: Request, @Body() body: unknown) {
    const { releaseNote, keepUploads } = createAttributes(body, 'devices', ReleasePhoneDto, id);
    return { data: await this.phones.release(id, request.get('Authorization') ?? '', releaseNote, keepUploads) };
  }
}
