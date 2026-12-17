import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ContributorsModule } from './contributors/contributors.module.js';
import { SpecialistsModule } from './specialists/specialists.module.js';

@Module({
  imports: [
    CatalogModule,
    SpecialistsModule,
    ContributorsModule,
    AnalyticsModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    // TODO(auth): register an APP_GUARD here that validates the ADMIN JWT issued
    // by identity-service (JWKS). No auth in this slice.
  ],
})
export class AppModule {}
