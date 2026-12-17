export type ContributorStatus = 'ACTIVE' | 'INVITED' | 'INACTIVE';
export type Gender = 'F' | 'M' | 'X' | 'NA';

/** Stored contributor. Counts are derived when responding. */
export interface Contributor {
  id: string;
  alias: string;
  name: string;
  email: string;
  community: string;
  variantCode: string;
  ageYears: number | null;
  gender: Gender | null;
  status: ContributorStatus;
  specialistId: string | null;
  createdAt: string;
}

/** Fields accepted when registering a contributor. */
export interface NewContributor {
  name: string;
  email: string;
  community: string;
  variantCode: string;
  ageYears?: number | null;
  gender?: Gender | null;
}

/** Contributor with derived counts before JSON:API serialization. */
export interface ContributorView extends Contributor {
  contributions: number;
  validatedTakes: number;
}
