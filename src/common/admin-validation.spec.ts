import { ValidationPipe } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AnalyticsService } from '../analytics/analytics.service.js';
import { InMemoryContributionStatsRepository } from '../analytics/in-memory-contribution-stats.repository.js';
import { ContributorsService } from '../contributors/contributors.service.js';
import { ContributorQueryDto } from '../contributors/dto/contributor-query.dto.js';
import { CreateContributorDto } from '../contributors/dto/create-contributor.dto.js';
import { InMemoryContributorRepository } from '../contributors/in-memory-contributor.repository.js';
import { buildSeed } from '../../test/seed.js';
import { CreateSpecialistDto } from '../specialists/dto/create-specialist.dto.js';
import { SpecialistQueryDto } from '../specialists/dto/specialist-query.dto.js';
import { InMemorySpecialistRepository } from '../specialists/in-memory-specialist.repository.js';
import { SpecialistsService } from '../specialists/specialists.service.js';
import { contributorLinks, specialistLink } from './jsonapi.js';
import { ParseUuidPipe } from './parse-uuid.pipe.js';

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });

function validate<T>(metatype: Type<T>, value: unknown, type: 'body' | 'query' = 'body'): Promise<unknown> {
  return pipe.transform(value, { type, metatype });
}

const specialistInput = {
  password: 'test-password',
  name: 'Especialista de prueba',
  email: 'specialist@example.invalid',
  institution: 'Institución de prueba',
  variantCodes: ['zongolica-ver'],
};

const contributorInput = {
  password: 'test-password',
  name: 'Colaborador de prueba',
  email: 'contributor@example.invalid',
  community: 'Comunidad de prueba',
  variantCode: 'zongolica-ver',
};

function services() {
  const seed = buildSeed();
  const specialists = new InMemorySpecialistRepository(seed.specialists);
  const contributors = new InMemoryContributorRepository(seed.contributors);
  const stats = new InMemoryContributionStatsRepository(seed.records);
  return {
    seed,
    specialists: new SpecialistsService(specialists, contributors, stats),
    contributors: new ContributorsService(contributors, specialists, stats),
    analytics: new AnalyticsService(specialists, contributors, stats),
  };
}

describe('Admin input contract', () => {
  it('treats blank filters as omitted values', async () => {
    expect(await validate(SpecialistQueryDto, { search: '', variant: '', status: '' }, 'query'))
      .toMatchObject({ search: undefined, variant: undefined, status: undefined });
    expect(await validate(ContributorQueryDto, {
      search: '', variant: '', status: '', specialistId: '', unassigned: '',
    }, 'query')).toMatchObject({
      search: undefined, variant: undefined, status: undefined, specialistId: undefined, unassigned: undefined,
    });
  });

  it('rejects unsupported boolean spellings and preserves true/false filters', async () => {
    for (const value of ['1', '0', 'yes', ['true', 'false']]) {
      await expect(validate(ContributorQueryDto, { unassigned: value }, 'query')).rejects.toThrow();
    }
    for (const value of ['true', 'false']) {
      expect(await validate(ContributorQueryDto, { unassigned: value }, 'query')).toMatchObject({ unassigned: value });
    }
  });

  it('validates trimmed fields before saving and disallows duplicate variant codes', async () => {
    await expect(validate(CreateSpecialistDto, { ...specialistInput, name: '   ' })).rejects.toThrow();
    await expect(validate(CreateSpecialistDto, { ...specialistInput, institution: '   ' })).rejects.toThrow();
    await expect(validate(CreateSpecialistDto, { ...specialistInput, variantCodes: ['zongolica-ver', 'zongolica-ver'] })).rejects.toThrow();
    await expect(validate(CreateContributorDto, { ...contributorInput, name: ' a ' })).rejects.toThrow();
    await expect(validate(CreateContributorDto, { ...contributorInput, community: '   ' })).rejects.toThrow();
    expect(await validate(CreateContributorDto, { ...contributorInput, name: '  Colaborador de prueba  ', ageYears: 0 }))
      .toMatchObject({ name: 'Colaborador de prueba', ageYears: 0 });
  });

  it('recognizes the same UUID in uppercase in paths, filters and assignment bodies', async () => {
    const id = 'c1268c48-b41d-4be9-bafe-d694fefa7315';
    expect(new ParseUuidPipe().transform(id.toUpperCase())).toBe(id);
    expect(await validate(ContributorQueryDto, { specialistId: id.toUpperCase() }, 'query'))
      .toMatchObject({ specialistId: id });
    expect(specialistLink({ data: { type: 'specialists', id: id.toUpperCase() } })).toBe(id);
    expect(contributorLinks({ data: [{ type: 'contributors', id: id.toUpperCase() }] })).toEqual([id]);
  });
});

describe('Admin domain contract', () => {
  it('rejects duplicate email accounts across both directories, case-insensitively', async () => {
    const { specialists, contributors } = services();
    await specialists.create(specialistInput);
    await expect(contributors.create({ ...contributorInput, email: specialistInput.email.toUpperCase() }))
      .rejects.toThrow('Ya existe una cuenta con ese correo.');
    await contributors.create(contributorInput);
    await expect(specialists.create({ ...specialistInput, email: contributorInput.email.toUpperCase() }))
      .rejects.toThrow('Ya existe una cuenta con ese correo.');
  });

  it('moves the contributor and their derived workload between specialists without double counting', async () => {
    const { seed, specialists, contributors, analytics } = services();
    const [first, second] = seed.specialists.filter((s) => s.status === 'ACTIVE' && s.variantCodes.includes('zongolica-ver'));
    const contributor = seed.contributors.find((c) => c.specialistId === first.id);
    if (!contributor) throw new Error('Missing assigned seed contributor');
    const before = (await analytics.summary());
    const firstBefore = (await specialists.detail(first.id));
    const secondBefore = (await specialists.detail(second.id));
    const old = (await contributors.list({ specialistId: first.id })).find((c) => c.id === contributor.id);
    if (!old) throw new Error('Missing contributor view');

    const updated = (await contributors.assign(contributor.id, second.id));
    expect(updated.specialistId).toBe(second.id);
    expect(updated.contributions).toBe(old.contributions);
    expect((await specialists.detail(first.id)).contributorCount).toBe(firstBefore.contributorCount - 1);
    expect((await specialists.detail(second.id)).contributorCount).toBe(secondBefore.contributorCount + 1);
    expect((await analytics.summary())).toEqual(before);
    expect((await analytics.bySpecialist()).data.find((s) => s.id === second.id)?.contributors)
      .toBe(secondBefore.contributorCount + 1);
  });

  it('keeps all seeded variants staffed by one or two active specialists and records within contributor lifetime', () => {
    const { seed } = services();
    for (const variant of new Set(seed.contributors.map((c) => c.variantCode))) {
      const active = seed.specialists.filter((s) => s.status === 'ACTIVE' && s.variantCodes.includes(variant));
      expect(active.length).toBeGreaterThanOrEqual(1);
      expect(active.length).toBeLessThanOrEqual(2);
    }
    for (const record of seed.records) {
      const contributor = seed.contributors.find((c) => c.id === record.contributorId);
      if (!contributor) throw new Error('Seed record has no contributor');
      expect(Date.parse(record.createdAt)).toBeGreaterThanOrEqual(Date.parse(contributor.createdAt));
    }
  });
});
