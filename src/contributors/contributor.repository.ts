import type { Contributor, NewContributor } from './contributor.js';

/**
 * Storage port for contributors. Injected by token so a durable adapter can be
 * dropped in later. Assignment mutates `specialistId` in place.
 */
export interface ContributorRepository {
  findAll(): Contributor[];
  findById(id: string): Contributor | undefined;
  findByEmail(email: string): Contributor | undefined;
  create(input: NewContributor): Contributor;
  setSpecialist(id: string, specialistId: string | null): Contributor | undefined;
}

export const CONTRIBUTOR_REPOSITORY = Symbol('ContributorRepository');
