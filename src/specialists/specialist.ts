export type SpecialistStatus = 'ACTIVE' | 'INVITED' | 'INACTIVE';

/** Stored specialist. Derived counts are added by the service when responding. */
export interface Specialist {
  id: string;
  name: string;
  email: string;
  institution: string;
  variantCodes: string[];
  status: SpecialistStatus;
  createdAt: string;
}

/** Fields accepted when registering a specialist. */
export interface NewSpecialist {
  name: string;
  email: string;
  institution: string;
  variantCodes: string[];
}

/** Specialist as returned by the API, with derived workload counts. */
export interface SpecialistView extends Specialist {
  contributorCount: number;
  pendingReviews: number;
  reviewedTakes: number;
}
