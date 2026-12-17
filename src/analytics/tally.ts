import type { ContributionRecord } from './contribution-stats.js';

export interface Tally {
  contributions: number;
  takes: number;
  accepted: number;
  rejected: number;
  pending: number;
  corrections: number;
}

/** Single source of truth for counting records; every analytics view uses it. */
export function tally(records: ContributionRecord[]): Tally {
  const result: Tally = {
    contributions: 0,
    takes: 0,
    accepted: 0,
    rejected: 0,
    pending: 0,
    corrections: 0,
  };
  for (const record of records) {
    result.contributions += 1;
    result.takes += record.takes;
    if (record.correctionRequested) result.corrections += 1;
    for (const verdict of record.verdicts) {
      if (verdict === 'ACCEPTED') result.accepted += 1;
      else if (verdict === 'REJECTED') result.rejected += 1;
      else result.pending += 1;
    }
  }
  return result;
}
