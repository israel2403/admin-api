import { Module } from '@nestjs/common';
import { DataModule } from '../data/data.module.js';
import { SpecialistsModule } from '../specialists/specialists.module.js';
import { ContributorsController } from './contributors.controller.js';
import { ContributorsService } from './contributors.service.js';

@Module({
  imports: [DataModule, SpecialistsModule],
  controllers: [ContributorsController],
  providers: [ContributorsService],
})
export class ContributorsModule {}
