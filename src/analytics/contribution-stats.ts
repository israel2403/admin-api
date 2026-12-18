export type Verdict = 'ACCEPTED' | 'REJECTED' | 'PENDING';

/**
 * One contribution ("donación"): three takes, each with a verdict. All analytics
 * derive from these records so the different charts agree with each other.
 */
export interface ContributionRecord {
  contributorId: string;
  categoryCode: string;
  variantCode: string;
  takes: number;
  createdAt: string;
  verdicts: Verdict[];
  correctionRequested: boolean;
}

/** Storage port for contribution/verdict records. Injected by token. */
export interface ContributionStatsRepository {
  findAll(): ContributionRecord[] | Promise<ContributionRecord[]>;
}

export const CONTRIBUTION_STATS_REPOSITORY = Symbol('ContributionStatsRepository');
