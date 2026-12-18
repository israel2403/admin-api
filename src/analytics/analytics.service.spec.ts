import { describe, expect, it } from 'vitest';
import { AnalyticsService } from './analytics.service.js';
import { InMemorySpecialistRepository } from '../specialists/in-memory-specialist.repository.js';
import { InMemoryContributorRepository } from '../contributors/in-memory-contributor.repository.js';
import { InMemoryContributionStatsRepository } from './in-memory-contribution-stats.repository.js';
import { buildSeed } from '../../test/seed.js';
import { WEEK_MS, weekStartUtc } from './weeks.js';
import type { ContributionRecord } from './contribution-stats.js';

function withSeed() {
  const seed = buildSeed();
  const specialists = new InMemorySpecialistRepository(seed.specialists);
  const contributors = new InMemoryContributorRepository(seed.contributors);
  const stats = new InMemoryContributionStatsRepository(seed.records);
  return { service: new AnalyticsService(specialists, contributors, stats), seed };
}

describe('AnalyticsService totals agree with each other', () => {
  it('summary.takes is the sum of by-category contributions times three', async () => {
    const { service } = withSeed();
    const summary = (await service.summary());
    const byCategory = (await service.byCategory()).data;
    const contributions = byCategory.reduce((acc, c) => acc + c.contributions, 0);
    expect(summary.contributions).toBe(contributions);
    expect(summary.takes).toBe(contributions * 3);
  });

  it('validated, rejected and pending takes partition the total takes', async () => {
    const { service } = withSeed();
    const s = (await service.summary());
    expect(s.validatedTakes + s.rejectedTakes + s.pendingReview).toBe(s.takes);
    expect(s.validatedTakes).toBeGreaterThan(0);
    expect(s.rejectedTakes).toBeGreaterThan(0);
    expect(s.pendingReview).toBeGreaterThan(0);
    expect(s.correctionsRequested).toBeGreaterThan(0);
  });

  it('by-category validatedTakes sums to summary.validatedTakes', async () => {
    const { service } = withSeed();
    const sum = (await service.byCategory()).data.reduce((acc, c) => acc + c.validatedTakes, 0);
    expect(sum).toBe((await service.summary()).validatedTakes);
  });

  it('by-variant contributions sum to summary.contributions', async () => {
    const { service } = withSeed();
    const sum = (await service.byVariant()).data.reduce((acc, v) => acc + v.contributions, 0);
    expect(sum).toBe((await service.summary()).contributions);
  });

  it('weekly over the seeded 12 weeks accounts for every contribution and validated take', async () => {
    const { service } = withSeed();
    const s = (await service.summary());
    const weekly = (await service.weekly(12)).data;
    expect(weekly).toHaveLength(12);
    expect(weekly.reduce((acc, w) => acc + w.received, 0)).toBe(s.takes);
    expect(weekly.reduce((acc, w) => acc + w.validated, 0)).toBe(s.validatedTakes);
    for (let i = 1; i < weekly.length; i += 1) {
      expect(new Date(weekly[i].weekStart).getTime()).toBeGreaterThan(
        new Date(weekly[i - 1].weekStart).getTime(),
      );
    }
  });

  it('gives every category and every seeded week data', async () => {
    const { service } = withSeed();
    expect((await service.byCategory()).data.every((c) => c.contributions > 0)).toBe(true);
    expect((await service.weekly(12)).data.every((w) => w.received > 0)).toBe(true);
  });

  it('by-specialist reviewed and pending counts match the assigned contributors', async () => {
    const { service, seed } = withSeed();
    const bySpecialist = (await service.bySpecialist()).data;
    const totalAssigned = seed.contributors.filter((c) => c.specialistId !== null).length;
    expect(bySpecialist.reduce((acc, s) => acc + s.contributors, 0)).toBe(totalAssigned);
    const summary = (await service.summary());
    const reviewed = bySpecialist.reduce((acc, s) => acc + s.reviewedTakes, 0);
    expect(reviewed).toBeLessThanOrEqual(summary.validatedTakes + summary.rejectedTakes);
  });
});

describe('AnalyticsService.weekly bucket boundaries', () => {
  const monday = weekStartUtc(new Date());

  function serviceWithRecords(records: ContributionRecord[]): AnalyticsService {
    return new AnalyticsService(
      new InMemorySpecialistRepository([]),
      new InMemoryContributorRepository([]),
      new InMemoryContributionStatsRepository(records),
    );
  }

  function record(createdAt: Date): ContributionRecord {
    return {
      contributorId: 'c',
      categoryCode: 'naturaleza',
      variantCode: 'zongolica-ver',
      takes: 3,
      createdAt: createdAt.toISOString(),
      verdicts: ['ACCEPTED', 'ACCEPTED', 'PENDING'],
      correctionRequested: false,
    };
  }

  it('separates Sunday 23:59:59 from Monday 00:00 into adjacent weeks', async () => {
    const sundayEnd = new Date(monday.getTime() - 1); // previous week, Sunday 23:59:59.999
    const mondayStart = new Date(monday.getTime()); // current week, Monday 00:00
    const service = serviceWithRecords([record(sundayEnd), record(mondayStart)]);
    const weekly = (await service.weekly(2)).data;
    expect(weekly).toHaveLength(2);
    expect(weekly[0].received).toBe(3); // older week holds the Sunday record (3 takes)
    expect(weekly[1].received).toBe(3); // current week holds the Monday record (3 takes)
    expect(weekly[0].validated).toBe(2);
    expect(weekly[1].validated).toBe(2);
  });

  it('defaults to empty buckets when there are no records', async () => {
    const service = serviceWithRecords([]);
    const weekly = (await service.weekly(3)).data;
    expect(weekly).toHaveLength(3);
    expect(weekly.every((w) => w.received === 0 && w.validated === 0)).toBe(true);
    expect(new Date(weekly[2].weekStart).getTime()).toBe(monday.getTime());
    expect(new Date(weekly[1].weekStart).getTime()).toBe(monday.getTime() - WEEK_MS);
  });
});
