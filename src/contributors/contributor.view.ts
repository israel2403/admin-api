import type { ContributionRecord } from '../analytics/contribution-stats.js';
import { tally } from '../analytics/tally.js';
import type { Contributor, ContributorView } from './contributor.js';

/** Shape a stored contributor into the API view with derived counts. */
export function toContributorView(
  contributor: Contributor,
  records: ContributionRecord[],
): ContributorView {
  const t = tally(records.filter((r) => r.contributorId === contributor.id));
  return {
    ...contributor,
    contributions: t.contributions,
    validatedTakes: t.accepted,
  };
}
