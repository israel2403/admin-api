import { Transform } from 'class-transformer';
import { trimText } from '../../common/input-transforms.js';
import { ArrayMinSize, ArrayUnique, IsArray, IsEmail, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { VARIANT_CODES } from '../../catalog/catalog.js';

export class CreateSpecialistDto {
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
  institution!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsString({ each: true })
  @IsIn(VARIANT_CODES, { each: true })
  variantCodes!: string[];
}


export class SpecialistProfileDto {
  @IsOptional()
  @Transform(trimText)
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @Length(1, 200)
  institution?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(VARIANT_CODES, { each: true })
  variantCodes?: string[];
}
