import { Transform } from 'class-transformer';
import { emptyQueryValue } from '../../common/input-transforms.js';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { VARIANT_CODES } from '../../catalog/catalog.js';
import type { SpecialistStatus } from '../specialist.js';

export class SpecialistQueryDto {
  @Transform(emptyQueryValue)
  @IsOptional()
  @IsString()
  search?: string;

  @Transform(emptyQueryValue)
  @IsOptional()
  @IsIn(VARIANT_CODES)
  variant?: string;

  @Transform(emptyQueryValue)
  @IsOptional()
  @IsIn(['ACTIVE', 'INVITED', 'INACTIVE'])
  status?: SpecialistStatus;
}
