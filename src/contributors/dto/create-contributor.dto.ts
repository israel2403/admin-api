import { Transform } from 'class-transformer';
import { trimText } from '../../common/input-transforms.js';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { VARIANT_CODES } from '../../catalog/catalog.js';
import type { Gender } from '../contributor.js';

export class CreateContributorDto {
  @Transform(trimText)
  @IsString()
  @Length(3, 120)
  name!: string;

  @IsString()
  @Length(1, 128)
  password!: string;

  @Transform(trimText)
  @IsEmail()
  email!: string;

  @Transform(trimText)
  @IsString()
  @Length(1, 200)
  community!: string;

  @IsIn(VARIANT_CODES)
  variantCode!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  ageYears?: number;

  @IsOptional()
  @IsIn(['F', 'M', 'X', 'NA'])
  gender?: Gender;
}
