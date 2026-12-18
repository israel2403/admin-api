import { randomUUID } from 'node:crypto';
import { CATEGORIES, VARIANTS, aliasPrefix } from '../src/catalog/catalog.js';
import type { Contributor } from '../src/contributors/contributor.js';
import type { Specialist } from '../src/specialists/specialist.js';
import type { ContributionRecord, Verdict } from '../src/analytics/contribution-stats.js';
import { WEEK_MS, weekStartUtc } from '../src/analytics/weeks.js';

export interface SeedData {
  specialists: Specialist[];
  contributors: Contributor[];
  records: ContributionRecord[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Deterministic PRNG so the fictional dataset is stable across restarts. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GIVEN_NAMES = [
  'Citlali', 'Xóchitl', 'Yolotl', 'Itzel', 'Necahual', 'Cuauhtémoc', 'Tlacaélel', 'Mazatl',
  'Ichtaca', 'Ameyalli', 'Zeltzin', 'Yoltzin', 'Chinami', 'Tepin', 'Xilotl', 'Meztli',
  'Yaotl', 'Quetzal', 'Nahui', 'Tlalli', 'Ehecatl', 'Kuali', 'Yolia', 'Tonal', 'Zyanya',
];
const SURNAMES = [
  'Cuauhtle', 'Ramos', 'Mazatecatl', 'Tlaxcaltecatl', 'Calpulli', 'Coatl', 'Xochipilli',
  'Tepetl', 'Atl', 'Chimali', 'Itzpapalotl', 'Huitzil', 'Miztli', 'Nochtli', 'Ocelotl',
  'Xicoténcatl', 'Nezahual', 'Tlalli', 'Miztli', 'Quetzal',
];
const COMMUNITIES: Record<string, string[]> = {
  'zongolica-ver': ['Zongolica', 'Tequila', 'Cuichapa', 'Omealca'],
  'huasteca-hgo': ['Huejutla', 'Yahualica', 'Huautla', 'Calnali'],
  'sierra-pue': ['Cuetzalan', 'Zacapoaxtla', 'Xochiapulco', 'Nauzontla'],
  otra: ['Otra comunidad'],
};

function iso(daysAgo: number, rng: () => number, now: number): string {
  const ms = now - daysAgo * DAY_MS - Math.floor(rng() * DAY_MS);
  return new Date(ms).toISOString();
}

function buildSpecialists(now: number, rng: () => number): Specialist[] {
  const defs: Array<Omit<Specialist, 'id' | 'createdAt'>> = [
    { name: 'Dra. Lucía Cuauhtle', email: 'lucia.cuauhtle@example.com', institution: 'Universidad Veracruzana', variantCodes: ['zongolica-ver'], status: 'ACTIVE' },
    { name: 'Mtro. Tlacaélel Ramos', email: 'tlacaelel.ramos@example.com', institution: 'Universidad Autónoma del Estado de Hidalgo', variantCodes: ['huasteca-hgo'], status: 'ACTIVE' },
    { name: 'Dra. Xóchitl Mazatecatl', email: 'xochitl.mazatecatl@example.com', institution: 'Benemérita Universidad Autónoma de Puebla', variantCodes: ['sierra-pue'], status: 'ACTIVE' },
    { name: 'Mtro. Cuauhtémoc Tlaxcaltecatl', email: 'cuauhtemoc.tlaxcaltecatl@example.com', institution: 'Instituto Nacional de Lenguas Indígenas', variantCodes: ['zongolica-ver', 'otra'], status: 'ACTIVE' },
    { name: 'Dra. Itzel Calpulli', email: 'itzel.calpulli@example.com', institution: 'Universidad Intercultural de Hidalgo', variantCodes: ['huasteca-hgo'], status: 'INVITED' },
    { name: 'Mtro. Necahual Coatl', email: 'necahual.coatl@example.com', institution: 'El Colegio de Puebla', variantCodes: ['sierra-pue'], status: 'INACTIVE' },
  ];
  return defs.map((d, i) => ({
    ...d,
    id: randomUUID(),
    createdAt: iso(320 - i * 40, rng, now),
  }));
}

function buildContributors(
  specialists: Specialist[],
  now: number,
  rng: () => number,
): Contributor[] {
  const contributors: Contributor[] = [];
  const perVariantCount = new Map<string, number>();
  const activeByVariant = new Map<string, Specialist[]>();
  for (const variant of VARIANTS) {
    activeByVariant.set(
      variant.code,
      specialists.filter((s) => s.status === 'ACTIVE' && s.variantCodes.includes(variant.code)),
    );
  }
  const genders: Array<Contributor['gender']> = ['F', 'M', 'X', 'NA', null];
  for (let i = 0; i < 40; i += 1) {
    const variant = VARIANTS[Math.floor(i / 10)];
    const count = perVariantCount.get(variant.code) ?? 0;
    perVariantCount.set(variant.code, count + 1);
    const alias = `COL-${aliasPrefix(variant.code)}-${100 + count}`;
    const given = GIVEN_NAMES[Math.floor(rng() * GIVEN_NAMES.length)];
    const surname = SURNAMES[Math.floor(rng() * SURNAMES.length)];
    const pool = activeByVariant.get(variant.code) ?? [];
    const unassigned = i % 5 === 4 || pool.length === 0;
    const specialist = unassigned ? null : pool[i % pool.length];
    const communities = COMMUNITIES[variant.code];
    contributors.push({
      id: randomUUID(),
      alias,
      name: `${given} ${surname}`,
      email: `${alias.toLowerCase()}@example.com`,
      community: communities[Math.floor(rng() * communities.length)],
      variantCode: variant.code,
      ageYears: rng() < 0.15 ? null : 18 + Math.floor(rng() * 63),
      gender: genders[Math.floor(rng() * genders.length)],
      status: i % 11 === 0 ? 'INVITED' : i % 13 === 0 ? 'INACTIVE' : 'ACTIVE',
      specialistId: specialist ? specialist.id : null,
      createdAt: iso(260 - i * 4, rng, now),
    });
  }
  return contributors;
}

function verdictFor(weekOffset: number, rng: () => number): Verdict {
  const r = rng();
  if (weekOffset >= 2) {
    if (r < 0.7) return 'ACCEPTED';
    if (r < 0.9) return 'REJECTED';
    return 'PENDING';
  }
  if (r < 0.4) return 'ACCEPTED';
  if (r < 0.5) return 'REJECTED';
  return 'PENDING';
}

function buildRecords(contributors: Contributor[], now: number, rng: () => number): ContributionRecord[] {
  const records: ContributionRecord[] = [];
  const currentWeekStart = weekStartUtc(new Date(now)).getTime();
  contributors.forEach((contributor, ci) => {
    const numContrib = 3 + Math.floor(rng() * 3);
    for (let j = 0; j < numContrib; j += 1) {
      const weekOffset = (ci + j) % 12;
      const weekStart = currentWeekStart - weekOffset * WEEK_MS;
      // Place the record inside its calendar week, never in the future.
      const span = Math.max(1, Math.min(WEEK_MS, now - weekStart));
      const createdAt = new Date(weekStart + Math.floor(rng() * span)).toISOString();
      const verdicts: Verdict[] = [0, 1, 2].map(() => verdictFor(weekOffset, rng));
      records.push({
        contributorId: contributor.id,
        categoryCode: CATEGORIES[(ci + j) % CATEGORIES.length].code,
        variantCode: contributor.variantCode,
        takes: 3,
        createdAt,
        verdicts,
        correctionRequested: verdicts.includes('REJECTED') && rng() < 0.5,
      });
    }
  });
  return records;
}

/** Build the whole fictional dataset. `now` is injectable for deterministic tests. */
export function buildSeed(now: number = Date.now()): SeedData {
  const rng = mulberry32(20261217);
  const specialists = buildSpecialists(now, rng);
  const contributors = buildContributors(specialists, now, rng);
  const records = buildRecords(contributors, now, rng);
  return { specialists, contributors, records };
}
