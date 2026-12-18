import { Inject, Injectable, Optional } from '@nestjs/common';
import { DATABASE, type SqlDatabase } from '../data/database.js';
import { SqlAnalytics } from '../data/sql-analytics.js';
import { CATEGORIES, VARIANTS } from '../catalog/catalog.js';
import { CONTRIBUTOR_REPOSITORY } from '../contributors/contributor.repository.js';
import type { ContributorRepository } from '../contributors/contributor.repository.js';
import { SPECIALIST_REPOSITORY } from '../specialists/specialist.repository.js';
import type { SpecialistRepository } from '../specialists/specialist.repository.js';
import { CONTRIBUTION_STATS_REPOSITORY } from './contribution-stats.js';
import type { ContributionStatsRepository } from './contribution-stats.js';
import { tally } from './tally.js';
import { WEEK_MS, weekStartUtc } from './weeks.js';

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(SPECIALIST_REPOSITORY) private readonly specialists: SpecialistRepository,
    @Inject(CONTRIBUTOR_REPOSITORY) private readonly contributors: ContributorRepository,
    @Inject(CONTRIBUTION_STATS_REPOSITORY) private readonly stats: ContributionStatsRepository,
    @Optional() @Inject(DATABASE) private readonly db?: SqlDatabase | null,
  ) {}

  async summary() {
    if (this.db) return new SqlAnalytics(this.db).summary();
    const contributors = await this.contributors.findAll();
    const specialists = await this.specialists.findAll();
    const t = tally(await this.stats.findAll());
    return {
      contributors: contributors.length,
      activeContributors: contributors.filter((c) => c.status === 'ACTIVE').length,
      specialists: specialists.length,
      activeSpecialists: specialists.filter((s) => s.status === 'ACTIVE').length,
      unassignedContributors: contributors.filter((c) => c.specialistId === null).length,
      contributions: t.contributions,
      takes: t.takes,
      validatedTakes: t.accepted,
      rejectedTakes: t.rejected,
      correctionsRequested: t.corrections,
      pendingReview: t.pending,
    };
  }

  async byCategory() {
    if (this.db) return new SqlAnalytics(this.db).byCategory();
    const records = await this.stats.findAll();
    return {
      data: CATEGORIES.map((category) => {
        const t = tally(records.filter((r) => r.categoryCode === category.code));
        return {
          code: category.code,
          label: category.label,
          contributions: t.contributions,
          validatedTakes: t.accepted,
        };
      }),
    };
  }

  async byVariant() {
    if (this.db) return new SqlAnalytics(this.db).byVariant();
    const records = await this.stats.findAll();
    const contributors = await this.contributors.findAll();
    const specialists = await this.specialists.findAll();
    return {
      data: VARIANTS.map((variant) => ({
        code: variant.code,
        label: variant.label,
        contributions: records.filter((r) => r.variantCode === variant.code).length,
        contributors: contributors.filter((c) => c.variantCode === variant.code).length,
        specialists: specialists.filter((s) => s.variantCodes.includes(variant.code)).length,
      })),
    };
  }

  /** Takes received vs takes validated per week, oldest first, weeks starting Monday (Mexico City). */
  async weekly(weeks: number) {
    if (this.db) return new SqlAnalytics(this.db).weekly(weeks);
    const buckets = new Map<number, { received: number; validated: number }>();
    for (const record of await this.stats.findAll()) {
      const key = weekStartUtc(new Date(record.createdAt)).getTime();
      const bucket = buckets.get(key) ?? { received: 0, validated: 0 };
      bucket.received += record.takes;
      bucket.validated += record.verdicts.filter((v) => v === 'ACCEPTED').length;
      buckets.set(key, bucket);
    }
    const currentWeekStart = weekStartUtc(new Date()).getTime();
    const data = [];
    for (let i = weeks - 1; i >= 0; i -= 1) {
      const weekStart = currentWeekStart - i * WEEK_MS;
      const bucket = buckets.get(weekStart) ?? { received: 0, validated: 0 };
      data.push({
        weekStart: new Date(weekStart).toISOString(),
        received: bucket.received,
        validated: bucket.validated,
      });
    }
    return { data };
  }

  async bySpecialist() {
    if (this.db) return new SqlAnalytics(this.db).bySpecialist();
    const contributors = await this.contributors.findAll();
    const records = await this.stats.findAll();
    return {
      data: (await this.specialists.findAll()).map((specialist) => {
        const assigned = new Set(
          contributors.filter((c) => c.specialistId === specialist.id).map((c) => c.id),
        );
        const t = tally(records.filter((r) => assigned.has(r.contributorId)));
        return {
          id: specialist.id,
          name: specialist.name,
          contributors: assigned.size,
          reviewedTakes: t.accepted + t.rejected,
          pendingReviews: t.pending,
        };
      }),
    };
  }
}
