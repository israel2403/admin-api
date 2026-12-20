import { PhonesController } from './phones/phones.controller.js';
import { PhonesService } from './phones/phones.service.js';
import { ReleasesModule } from './releases/releases.module.js';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AdminGuard } from './data/auth.js';
import { DataModule } from './data/data.module.js';
import { HealthController } from './data/health.controller.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ContributorsModule } from './contributors/contributors.module.js';
import { SpecialistsModule } from './specialists/specialists.module.js';

@Module({
  controllers: [HealthController, PhonesController],
  imports: [
    DataModule,
    ReleasesModule,
    CatalogModule,
    SpecialistsModule,
    ContributorsModule,
    AnalyticsModule,
  ],
  providers: [
    PhonesService,
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_GUARD, useClass: AdminGuard },
  ],
})
export class AppModule {}
