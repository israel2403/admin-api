import { Equals, IsInt, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { ApiException } from '../common/api-error.js';
import { createAttributes } from '../common/jsonapi.js';

export class ReleaseAttributes {
  @IsInt() @Min(1) @Max(2147483647) versionCode: number;
  @IsString() @Length(1, 40) @Matches(/^[^\0]+$/u) versionName: string;
  @IsInt() @Min(0) minVersionCode: number;
  @IsString() @Matches(/^[0-9a-f]{64}$/) sha256: string;
  @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER) size: number;
  @IsString() downloadUrl: string;
  @IsString() @MaxLength(1000) @Matches(/^[^\0]*$/u) notes: string;
}

export function publication(body: unknown, host: string) {
  const value = createAttributes(body, 'app-releases', ReleaseAttributes);
  if (value.minVersionCode > value.versionCode) {
    throw ApiException.failure('INVALID_VALUE', 'La versión mínima supera la versión publicada.', {
      pointer: '/data/attributes/minVersionCode',
    });
  }
  if (value.downloadUrl !== `https://${host}/app/tepetl-${value.versionCode}.apk`) {
    throw ApiException.failure('INVALID_VALUE', 'URL de descarga inválida.', {
      pointer: '/data/attributes/downloadUrl',
    });
  }
  return value;
}

export class Withdrawal {
  @Equals(true) withdrawn: boolean;
}
