import { Module } from '@nestjs/common';
import { DATABASE, type SqlDatabase } from '../data/database.js';
import { InMemoryReleases, PostgresReleases, RELEASES } from './release.repository.js';
import { ReleasesController } from './releases.controller.js';

@Module({
  controllers: [ReleasesController],
  providers: [
    {
      provide: RELEASES,
      inject: [DATABASE],
      useFactory: (db: SqlDatabase | null) => (db ? new PostgresReleases(db) : new InMemoryReleases()),
    },
  ],
})
export class ReleasesModule {}
