import { Module } from '@nestjs/common';
import { DataModule } from '../data/data.module.js';
import { SpecialistsController } from './specialists.controller.js';
import { SpecialistsService } from './specialists.service.js';

@Module({
  imports: [DataModule],
  controllers: [SpecialistsController],
  providers: [SpecialistsService],
  exports: [SpecialistsService],
})
export class SpecialistsModule {}
