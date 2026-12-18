import type { SqlDatabase } from './database.js';
import { changeAssignment } from './events.js';
import type { SpecialistRepository } from '../specialists/specialist.repository.js';
import type { NewSpecialist, Specialist } from '../specialists/specialist.js';
import type { ContributorRepository } from '../contributors/contributor.repository.js';
import type { NewContributor, Contributor } from '../contributors/contributor.js';
import type { ContributionRecord, ContributionStatsRepository } from '../analytics/contribution-stats.js';
import { ApiException, errorItem, type ApiErrorItem } from '../common/api-error.js';
import { assignmentBlockReason } from '../common/assignment.js';

const specialistQuery = `SELECT p.id,p.full_name AS name,coalesce(s.institutional_email,'') AS email,
  coalesce(s.institution,'') AS institution,coalesce(s.variants,'{}') AS "variantCodes",
  CASE WHEN p.status='ACTIVE' THEN 'ACTIVE' ELSE 'INACTIVE' END AS status,p.created_at AS "createdAt"
  FROM admin.people p LEFT JOIN admin.specialist_profiles s ON s.person_id=p.id WHERE 'SPECIALIST'=ANY(p.roles)`;
export const contributorSql = `SELECT p.id,p.full_name AS name,'COL-' || upper(substr(p.id::text,1,8)) AS alias,
  '' AS email,coalesce(pro.community,'') AS community,coalesce(c.variant_code,p.default_variant,pro.variant_code,'') AS "variantCode",
  pro.age_years AS "ageYears",pro.gender,
  CASE WHEN p.status='ACTIVE' THEN 'ACTIVE' ELSE 'INACTIVE' END AS status,
  a.specialist_id AS "specialistId",p.created_at AS "createdAt"
  FROM admin.people p LEFT JOIN admin.contributor_profiles pro ON pro.person_id=p.id
  LEFT JOIN admin.assignments a ON a.contributor_id=p.id
  LEFT JOIN LATERAL (SELECT variant_code FROM admin.contributions WHERE contributor_id=p.id AND deleted_at IS NULL
    ORDER BY created_at DESC,id DESC LIMIT 1) c ON true WHERE 'CONTRIBUTOR'=ANY(p.roles)`;
const statsQuery = `SELECT c.contributor_id AS "contributorId",c.category_code AS "categoryCode",c.variant_code AS "variantCode",
  cardinality(c.takes) AS takes,c.created_at AS "createdAt",
  ARRAY(SELECT CASE v.verdict WHEN 'CORRECT' THEN 'ACCEPTED' WHEN 'INCORRECT' THEN 'REJECTED' ELSE 'PENDING' END
    FROM unnest(c.takes) n LEFT JOIN admin.verdicts v ON v.contribution_id=c.id AND v.take_number=n ORDER BY n) AS verdicts,
  (r.correction_requested_at IS NOT NULL) AS "correctionRequested"
  FROM admin.contributions c LEFT JOIN admin.review_state r ON r.contribution_id=c.id WHERE c.deleted_at IS NULL`;

function date<T extends { createdAt: string }>(row: T): T {
  return { ...row, createdAt: new Date(row.createdAt).toISOString() };
}

export class PostgresSpecialists implements SpecialistRepository {
  constructor(private readonly db: SqlDatabase) {}
  async findAll() { return (await this.db.query<Specialist>(specialistQuery + ' ORDER BY p.full_name,p.id')).map(date); }
  async findById(id: string) {
    const [row] = await this.db.query<Specialist>(specialistQuery + ' AND p.id=$1', [id]);
    return row && date(row);
  }
  async findByEmail() { return undefined; } // Identity owns login emails and uniqueness.
  async create(input: NewSpecialist, id?: string) {
    if (!id) throw new Error('Identity registration required');
    await this.db.transaction(async (tx) => {
      await saveNewPerson(tx,id,input.name,'SPECIALIST');
      await tx.query(`INSERT INTO admin.specialist_profiles VALUES ($1,$2,$3,$4)
        ON CONFLICT(person_id) DO UPDATE SET institution=excluded.institution,variants=excluded.variants,
        institutional_email=excluded.institutional_email`, [id,input.institution,input.variantCodes,input.email]);
    });
    const row = await this.findById(id);
    if (!row) throw new Error('New specialist missing');
    return row;
  }
  async updateProfile(id: string, input: Pick<NewSpecialist,'institution'|'variantCodes'|'email'>) {
    await this.db.transaction(async (tx) => {
      const [person] = await tx.query("SELECT id FROM admin.people WHERE id=$1 AND 'SPECIALIST'=ANY(roles) FOR UPDATE", [id]);
      if (!person) throw ApiException.notFound('Especialista no encontrado.');
      await tx.query(`INSERT INTO admin.specialist_profiles VALUES ($1,$2,$3,$4)
        ON CONFLICT(person_id) DO UPDATE SET institution=excluded.institution,variants=excluded.variants,
        institutional_email=excluded.institutional_email`, [id,input.institution,input.variantCodes,input.email || null]);
    });
  }
}

async function saveNewPerson(db: SqlDatabase, id: string, name: string, role: string) {
  // The real Kafka snapshot can arrive first; never replace its version or status.
  await db.query(`INSERT INTO admin.people VALUES ($1,$2,ARRAY[$3]::text[],'ACTIVE',-1,NULL,now(),now())
    ON CONFLICT(id) DO NOTHING`, [id,name,role]);
}

export class PostgresContributors implements ContributorRepository {
  constructor(private readonly db: SqlDatabase) {}
  async findAll() { return (await this.db.query<Contributor>(contributorSql + ' ORDER BY p.full_name,p.id')).map(date); }
  async findById(id: string) {
    const [row] = await this.db.query<Contributor>(contributorSql + ' AND p.id=$1', [id]);
    return row && date(row);
  }
  async findByEmail() { return undefined; }
  async create(input: NewContributor, id?: string) {
    if (!id) throw new Error('Identity registration required');
    await this.db.transaction(async (tx) => {
      await saveNewPerson(tx,id,input.name,'CONTRIBUTOR');
      await tx.query(`INSERT INTO admin.contributor_profiles (person_id,community,age_years,gender,variant_code)
        VALUES ($1,$2,$3,$4,$5) ON CONFLICT(person_id) DO UPDATE SET community=excluded.community,
        age_years=excluded.age_years,gender=excluded.gender,variant_code=excluded.variant_code`,
      [id,input.community,input.ageYears ?? null,input.gender ?? null,input.variantCode]);
    });
    const row = await this.findById(id);
    if (!row) throw new Error('New contributor missing');
    return row;
  }
  async setSpecialist(id: string, specialistId: string | null) {
    await this.setSpecialists([id],specialistId);
    return this.findById(id);
  }
  async setSpecialists(ids: string[], specialistId: string | null) {
    await this.db.transaction(async (tx) => {
      // Serializes concurrent assignment changes and checks roles/coverage under the same transaction.
      const lockIds = [...new Set([...ids,...(specialistId ? [specialistId] : [])])].sort();
      await tx.query('SELECT id FROM admin.people WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [lockIds]);
      const specialist = specialistId ? await new PostgresSpecialists(tx).findById(specialistId) : null;
      if (specialistId && !specialist) throw ApiException.notFound('Especialista no encontrado.');
      const failures: ApiErrorItem[] = [];
      for (const [index,id] of ids.entries()) {
        const contributor = await new PostgresContributors(tx).findById(id);
        const source = { pointer: `/data/${index}` };
        if (!contributor) failures.push(errorItem('RESOURCE_NOT_FOUND','Colaborador no encontrado.',source));
        else if (specialist) {
          const reason = assignmentBlockReason(specialist,contributor);
          if (reason) failures.push(errorItem('INVALID_STATE_TRANSITION',reason,source));
        }
      }
      if (failures.length) throw new ApiException(failures,failures.some((f) => f.status==='409') ? 409 : 404);
      for (const id of new Set(ids)) await changeAssignment(tx,id,specialistId);
    });
  }
}

export class PostgresStats implements ContributionStatsRepository {
  constructor(private readonly db: SqlDatabase) {}
  async findAll() { return (await this.db.query<ContributionRecord>(statsQuery)).map(date); }
}
