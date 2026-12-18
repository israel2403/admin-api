import { Inject, Injectable } from '@nestjs/common';
import { ApiException, errorItem, type ApiErrorItem } from '../common/api-error.js';
import { assignmentBlockReason } from '../common/assignment.js';
import { CONTRIBUTION_STATS_REPOSITORY } from '../analytics/contribution-stats.js';
import type { ContributionRecord, ContributionStatsRepository } from '../analytics/contribution-stats.js';
import { tally } from '../analytics/tally.js';
import { CONTRIBUTOR_REPOSITORY } from '../contributors/contributor.repository.js';
import type { ContributorRepository } from '../contributors/contributor.repository.js';
import type { Contributor, ContributorView } from '../contributors/contributor.js';
import { toContributorView } from '../contributors/contributor.view.js';
import type { CreateSpecialistDto, SpecialistProfileDto } from './dto/create-specialist.dto.js';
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

  async list(query: SpecialistQueryDto): Promise<SpecialistView[]> {
    const search = query.search?.trim().toLowerCase();
    const [specialists, contributors, records] = await Promise.all([this.specialists.findAll(), this.contributors.findAll(), this.stats.findAll()]);
    return specialists
      .filter(
        (s) =>
          !search ||
          s.name.toLowerCase().includes(search) ||
          s.email.toLowerCase().includes(search) ||
          s.institution.toLowerCase().includes(search),
      )
      .filter((s) => !query.variant || s.variantCodes.includes(query.variant))
      .filter((s) => !query.status || s.status === query.status)
      .map((s) => this.view(s, contributors, records));
  }

  async detail(id: string): Promise<SpecialistDetail> {
    const specialist = await this.requireSpecialist(id);
    const records = await this.stats.findAll();
    const allContributors = await this.contributors.findAll();
    const contributors = allContributors
      .filter((c) => c.specialistId === id)
      .map((c) => toContributorView(c, records));
    return { ...this.view(specialist, allContributors, records), contributors };
  }

  async create(dto: CreateSpecialistDto, id?: string): Promise<SpecialistView> {
    if (await this.specialists.findByEmail(dto.email) || await this.contributors.findByEmail(dto.email)) {
      throw ApiException.duplicateEmail();
    }
    return this.view(await this.specialists.create(dto, id), await this.contributors.findAll(), await this.stats.findAll());
  }

  async updateProfile(id: string, input: SpecialistProfileDto) {
    const current = await this.requireSpecialist(id);
    await this.specialists.updateProfile?.(id, {
      institution: input.institution ?? current.institution,
      variantCodes: input.variantCodes ?? current.variantCodes,
      email: input.email === null ? '' : input.email ?? current.email,
    });
    return this.detail(id);
  }

  /** Bulk assignment is all-or-nothing: any blocked id rejects the whole batch. */
  async bulkAssign(id: string, contributorIds: string[]): Promise<void> {
    const specialist = await this.requireSpecialist(id);
    const failures: ApiErrorItem[] = [];
    for (const [index, contributorId] of contributorIds.entries()) {
      const contributor = await this.contributors.findById(contributorId);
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
    await this.contributors.setSpecialists(contributorIds, id);
  }

  private async requireSpecialist(id: string): Promise<Specialist> {
    const specialist = await this.specialists.findById(id);
    if (!specialist) throw ApiException.notFound('Especialista no encontrado.');
    return specialist;
  }

  private view(specialist: Specialist, contributors: Contributor[], records: ContributionRecord[]): SpecialistView {
    const assigned = contributors.filter((c) => c.specialistId === specialist.id);
    const ids = new Set(assigned.map((c) => c.id));
    const t = tally(records.filter((r) => ids.has(r.contributorId)));
    return {
      ...specialist,
      contributorCount: assigned.length,
      pendingReviews: t.pending,
      reviewedTakes: t.accepted + t.rejected,
    };
  }
}
