import { Inject, Injectable } from '@nestjs/common';
import { ApiException } from '../common/api-error.js';
import { assignmentBlockReason } from '../common/assignment.js';
import { CONTRIBUTION_STATS_REPOSITORY } from '../analytics/contribution-stats.js';
import type { ContributionStatsRepository } from '../analytics/contribution-stats.js';
import { SPECIALIST_REPOSITORY } from '../specialists/specialist.repository.js';
import type { SpecialistRepository } from '../specialists/specialist.repository.js';
import type { Contributor, ContributorView } from './contributor.js';
import { toContributorView } from './contributor.view.js';
import { CONTRIBUTOR_REPOSITORY } from './contributor.repository.js';
import type { ContributorRepository } from './contributor.repository.js';
import type { CreateContributorDto } from './dto/create-contributor.dto.js';
import type { ContributorQueryDto } from './dto/contributor-query.dto.js';

@Injectable()
export class ContributorsService {
  constructor(
    @Inject(CONTRIBUTOR_REPOSITORY) private readonly contributors: ContributorRepository,
    @Inject(SPECIALIST_REPOSITORY) private readonly specialists: SpecialistRepository,
    @Inject(CONTRIBUTION_STATS_REPOSITORY) private readonly stats: ContributionStatsRepository,
  ) {}

  list(query: ContributorQueryDto): ContributorView[] {
    const search = query.search?.trim().toLowerCase();
    return this.contributors
      .findAll()
      .filter(
        (c) =>
          !search ||
          c.alias.toLowerCase().includes(search) ||
          c.name.toLowerCase().includes(search) ||
          c.email.toLowerCase().includes(search) ||
          c.community.toLowerCase().includes(search),
      )
      .filter((c) => !query.variant || c.variantCode === query.variant)
      .filter((c) => !query.specialistId || c.specialistId === query.specialistId)
      .filter((c) => {
        if (query.unassigned === 'true') return c.specialistId === null;
        if (query.unassigned === 'false') return c.specialistId !== null;
        return true;
      })
      .filter((c) => !query.status || c.status === query.status)
      .map((c) => this.view(c));
  }

  create(dto: CreateContributorDto): ContributorView {
    if (this.contributors.findByEmail(dto.email) || this.specialists.findByEmail(dto.email)) {
      throw ApiException.duplicateEmail();
    }
    return this.view(this.contributors.create(dto));
  }

  assign(contributorId: string, specialistId: string): ContributorView {
    const contributor = this.requireContributor(contributorId);
    const specialist = this.specialists.findById(specialistId);
    if (!specialist) throw ApiException.notFound('Especialista no encontrado.', { pointer: '/data/id' });
    const reason = assignmentBlockReason(specialist, contributor);
    if (reason) throw ApiException.conflict(reason, { pointer: '/data' });
    this.contributors.setSpecialist(contributorId, specialistId);
    return this.view(this.requireContributor(contributorId));
  }

  unassign(contributorId: string): void {
    this.requireContributor(contributorId);
    this.contributors.setSpecialist(contributorId, null);
  }

  private requireContributor(id: string): Contributor {
    const contributor = this.contributors.findById(id);
    if (!contributor) throw ApiException.notFound('Colaborador no encontrado.');
    return contributor;
  }

  private view(contributor: Contributor): ContributorView {
    return toContributorView(contributor, this.stats.findAll());
  }
}
