import type { ContributionRecord, ContributionStatsRepository } from './contribution-stats.js';

export class InMemoryContributionStatsRepository implements ContributionStatsRepository {
  private readonly records: ContributionRecord[];

  constructor(seed: ContributionRecord[] = []) {
    this.records = [...seed];
  }

  findAll(): ContributionRecord[] {
    return [...this.records];
  }
}
