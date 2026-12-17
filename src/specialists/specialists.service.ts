import { Inject, Injectable } from '@nestjs/common';
import { ApiException, errorItem, type ApiErrorItem } from '../common/api-error.js';
import { assignmentBlockReason } from '../common/assignment.js';
import { CONTRIBUTION_STATS_REPOSITORY } from '../analytics/contribution-stats.js';
import type { ContributionStatsRepository } from '../analytics/contribution-stats.js';
import { tally } from '../analytics/tally.js';
import { CONTRIBUTOR_REPOSITORY } from '../contributors/contributor.repository.js';
import type { ContributorRepository } from '../contributors/contributor.repository.js';
import type { ContributorView } from '../contributors/contributor.js';
import { toContributorView } from '../contributors/contributor.view.js';
import type { CreateSpecialistDto } from './dto/create-specialist.dto.js';
import type { SpecialistQueryDto } from './dto/specialist-query.dto.js';
import type { Specialist, SpecialistView } from './specialist.js';
import { SPECIALIST_REPOSITORY } from './specialist.repository.js';
import type { SpecialistRepository } from './specialist.repository.js';

export type SpecialistDetail = SpecialistView & { contributors: ContributorView[] };

@Injectable()
export class SpecialistsService {
  constructor(
    @Inject(SPECIALIST_REPOSITORY) private readonly specialists: SpecialistRepository,
    @Inject(CONTRIBUTOR_REPOSITORY) private readonly contributors: ContributorRepository,
    @Inject(CONTRIBUTION_STATS_REPOSITORY) private readonly stats: ContributionStatsRepository,
  ) {}

  list(query: SpecialistQueryDto): SpecialistView[] {
    const search = query.search?.trim().toLowerCase();
    return this.specialists
      .findAll()
      .filter(
        (s) =>
          !search ||
          s.name.toLowerCase().includes(search) ||
          s.email.toLowerCase().includes(search) ||
          s.institution.toLowerCase().includes(search),
      )
      .filter((s) => !query.variant || s.variantCodes.includes(query.variant))
      .filter((s) => !query.status || s.status === query.status)
      .map((s) => this.view(s));
  }

  detail(id: string): SpecialistDetail {
    const specialist = this.requireSpecialist(id);
    const records = this.stats.findAll();
    const contributors = this.contributors
      .findAll()
      .filter((c) => c.specialistId === id)
      .map((c) => toContributorView(c, records));
    return { ...this.view(specialist), contributors };
  }

  create(dto: CreateSpecialistDto): SpecialistView {
    if (this.specialists.findByEmail(dto.email) || this.contributors.findByEmail(dto.email)) {
      throw ApiException.duplicateEmail();
    }
    // Registration only creates an invitation. Active variant coverage stays unchanged.
    return this.view(this.specialists.create(dto));
  }

  /** Bulk assignment is all-or-nothing: any blocked id rejects the whole batch. */
  bulkAssign(id: string, contributorIds: string[]): void {
    const specialist = this.requireSpecialist(id);
    const failures: ApiErrorItem[] = [];
    for (const [index, contributorId] of contributorIds.entries()) {
      const contributor = this.contributors.findById(contributorId);
      const source = { pointer: `/data/${index}` };
      if (!contributor) {
        failures.push(errorItem('RESOURCE_NOT_FOUND', 'Colaborador no encontrado.', source));
        continue;
      }
      const reason = assignmentBlockReason(specialist, contributor);
      if (reason) failures.push(errorItem('INVALID_STATE_TRANSITION', reason, source));
    }
    if (failures.length) {
      throw new ApiException(failures, failures.some((error) => error.status === '409') ? 409 : 404);
    }
    for (const contributorId of contributorIds) {
      this.contributors.setSpecialist(contributorId, id);
    }
  }

  private requireSpecialist(id: string): Specialist {
    const specialist = this.specialists.findById(id);
    if (!specialist) throw ApiException.notFound('Especialista no encontrado.');
    return specialist;
  }

  private view(specialist: Specialist): SpecialistView {
    const assigned = this.contributors.findAll().filter((c) => c.specialistId === specialist.id);
    const ids = new Set(assigned.map((c) => c.id));
    const t = tally(this.stats.findAll().filter((r) => ids.has(r.contributorId)));
    return {
      ...specialist,
      contributorCount: assigned.length,
      pendingReviews: t.pending,
      reviewedTakes: t.accepted + t.rejected,
    };
  }
}
