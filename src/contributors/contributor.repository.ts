import type { Contributor, NewContributor } from './contributor.js';

/**
 * Storage port for contributors. Injected by token so a durable adapter can be
 * dropped in later. Assignment mutates `specialistId` in place.
 */
export interface ContributorRepository {
  findAll(): Contributor[] | Promise<Contributor[]>;
  findById(id: string): Contributor | undefined | Promise<Contributor | undefined>;
  findByEmail(email: string): Contributor | undefined | Promise<Contributor | undefined>;
  create(input: NewContributor, id?: string): Contributor | Promise<Contributor>;
  setSpecialist(id: string, specialistId: string | null): Contributor | undefined | Promise<Contributor | undefined>;
  setSpecialists(ids: string[], specialistId: string | null): void | Promise<void>;
}

export const CONTRIBUTOR_REPOSITORY = Symbol('ContributorRepository');
