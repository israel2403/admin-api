import { randomUUID } from 'node:crypto';
import { aliasPrefix } from '../catalog/catalog.js';
import type { Contributor, NewContributor } from './contributor.js';
import type { ContributorRepository } from './contributor.repository.js';

export class InMemoryContributorRepository implements ContributorRepository {
  private readonly contributors: Contributor[];

  constructor(seed: Contributor[] = []) {
    this.contributors = [...seed];
  }

  findAll(): Contributor[] {
    return [...this.contributors];
  }

  findById(id: string): Contributor | undefined {
    return this.contributors.find((c) => c.id === id);
  }

  findByEmail(email: string): Contributor | undefined {
    const target = email.trim().toLowerCase();
    return this.contributors.find((c) => c.email.toLowerCase() === target);
  }

  create(input: NewContributor, id = randomUUID()): Contributor {
    const contributor: Contributor = {
      id,
      alias: this.nextAlias(input.variantCode),
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      community: input.community.trim(),
      variantCode: input.variantCode,
      ageYears: input.ageYears ?? null,
      gender: input.gender ?? null,
      status: 'ACTIVE',
      specialistId: null,
      createdAt: new Date().toISOString(),
    };
    this.contributors.push(contributor);
    return contributor;
  }

  setSpecialist(id: string, specialistId: string | null): Contributor | undefined {
    const contributor = this.findById(id);
    if (!contributor) return undefined;
    contributor.specialistId = specialistId;
    return contributor;
  }

  setSpecialists(ids: string[], specialistId: string | null) {
    for (const id of ids) this.setSpecialist(id, specialistId);
  }

  /** Public pseudonymous id, e.g. COL-ZON-108, sequenced per variant from 100. */
  private nextAlias(variantCode: string): string {
    const count = this.contributors.filter((c) => c.variantCode === variantCode).length;
    return `COL-${aliasPrefix(variantCode)}-${100 + count}`;
  }
}
