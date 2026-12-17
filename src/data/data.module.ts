import { Module } from '@nestjs/common';
import { buildSeed, type SeedData } from './seed.js';
import { SPECIALIST_REPOSITORY } from '../specialists/specialist.repository.js';
import { InMemorySpecialistRepository } from '../specialists/in-memory-specialist.repository.js';
import { CONTRIBUTOR_REPOSITORY } from '../contributors/contributor.repository.js';
import { InMemoryContributorRepository } from '../contributors/in-memory-contributor.repository.js';
import { CONTRIBUTION_STATS_REPOSITORY } from '../analytics/contribution-stats.js';
import { InMemoryContributionStatsRepository } from '../analytics/in-memory-contribution-stats.repository.js';

export const SEED = Symbol('SeedData');

/**
 * Infrastructure module: builds the fictional dataset once per application and
 * binds the three storage ports to their in-memory adapters. A durable adapter
 * (Postgres, Kafka-fed) replaces these providers without touching the services.
 */
@Module({
  providers: [
    { provide: SEED, useFactory: (): SeedData => buildSeed() },
    {
      provide: SPECIALIST_REPOSITORY,
      useFactory: (seed: SeedData) => new InMemorySpecialistRepository(seed.specialists),
      inject: [SEED],
    },
    {
      provide: CONTRIBUTOR_REPOSITORY,
      useFactory: (seed: SeedData) => new InMemoryContributorRepository(seed.contributors),
      inject: [SEED],
    },
    {
      provide: CONTRIBUTION_STATS_REPOSITORY,
      useFactory: (seed: SeedData) => new InMemoryContributionStatsRepository(seed.records),
      inject: [SEED],
    },
  ],
  exports: [SPECIALIST_REPOSITORY, CONTRIBUTOR_REPOSITORY, CONTRIBUTION_STATS_REPOSITORY],
})
export class DataModule {}
