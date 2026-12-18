import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { SPECIALIST_REPOSITORY } from '../specialists/specialist.repository.js';
import { InMemorySpecialistRepository } from '../specialists/in-memory-specialist.repository.js';
import { CONTRIBUTOR_REPOSITORY } from '../contributors/contributor.repository.js';
import { InMemoryContributorRepository } from '../contributors/in-memory-contributor.repository.js';
import { CONTRIBUTION_STATS_REPOSITORY } from '../analytics/contribution-stats.js';
import { InMemoryContributionStatsRepository } from '../analytics/in-memory-contribution-stats.repository.js';
import { CONFIG, configuration, type AdminConfig } from './config.js';
import { DATABASE, openDatabase, type SqlDatabase } from './database.js';
import { PostgresContributors, PostgresSpecialists, PostgresStats } from './postgres-repositories.js';
import { startKafka, type KafkaRuntime } from './kafka.js';
import { IdentityRegistration, TOKEN_VERIFIER, verifier } from './auth.js';

export const KAFKA = Symbol('KafkaRuntime');
@Injectable()
class Shutdown implements OnApplicationShutdown {
  constructor(@Inject(DATABASE) private readonly db: SqlDatabase | null, @Inject(KAFKA) private readonly kafka: KafkaRuntime | null) {}
  async onApplicationShutdown() {
    await this.kafka?.close();
    await this.db?.close();
  }
}

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => configuration() },
    { provide: DATABASE, useFactory: (config: AdminConfig) => config.postgres ? openDatabase(config.postgres) : null, inject: [CONFIG] },
    { provide: KAFKA, useFactory: (config: AdminConfig, db: SqlDatabase | null) => config.kafka && db ? startKafka(db,config.kafka) : null, inject: [CONFIG,DATABASE] },
    { provide: TOKEN_VERIFIER, useFactory: verifier, inject: [CONFIG] },
    IdentityRegistration, Shutdown,
    { provide: SPECIALIST_REPOSITORY, useFactory: (db: SqlDatabase | null) => db ? new PostgresSpecialists(db) : new InMemorySpecialistRepository(), inject: [DATABASE] },
    { provide: CONTRIBUTOR_REPOSITORY, useFactory: (db: SqlDatabase | null) => db ? new PostgresContributors(db) : new InMemoryContributorRepository(), inject: [DATABASE] },
    { provide: CONTRIBUTION_STATS_REPOSITORY, useFactory: (db: SqlDatabase | null) => db ? new PostgresStats(db) : new InMemoryContributionStatsRepository([]), inject: [DATABASE] },
  ],
  exports: [CONFIG,DATABASE,KAFKA,TOKEN_VERIFIER,IdentityRegistration,SPECIALIST_REPOSITORY,CONTRIBUTOR_REPOSITORY,CONTRIBUTION_STATS_REPOSITORY],
})
export class DataModule {}
