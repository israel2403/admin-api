import { Transform } from 'class-transformer';
import { emptyQueryValue, lowerUuid } from '../../common/input-transforms.js';
import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { VARIANT_CODES } from '../../catalog/catalog.js';
import type { ContributorStatus } from '../contributor.js';

export class ContributorQueryDto {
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
  @Transform(lowerUuid)
  @IsUUID('all')
  specialistId?: string;

  @Transform(emptyQueryValue)
  @IsOptional()
  @IsIn(['true', 'false'])
  unassigned?: string;

  @Transform(emptyQueryValue)
  @IsOptional()
  @IsIn(['ACTIVE', 'INVITED', 'INACTIVE'])
  status?: ContributorStatus;
}
