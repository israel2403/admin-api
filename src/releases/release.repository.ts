import { randomUUID } from 'node:crypto';
import type { SqlDatabase } from '../data/database.js';
import type { ReleaseAttributes } from './release.dto.js';

export interface Release extends ReleaseAttributes {
  id: string;
  publishedBy: string;
  publishedAt: Date;
  withdrawnAt: Date | null;
}
export const RELEASES = Symbol('ReleaseRepository');
export interface ReleaseRepository {
  latest(): Promise<Release | undefined>;
  list(): Promise<Release[]>;
  publish(input: ReleaseAttributes, adminId: string): Promise<Release | undefined>;
  withdraw(id: string): Promise<Release | undefined>;
}

export class InMemoryReleases implements ReleaseRepository {
  private readonly rows: Release[] = [];
  async latest() {
    return this.rows.find((row) => !row.withdrawnAt);
  }
  async list() {
    return [...this.rows];
  }
  async publish(input: ReleaseAttributes, adminId: string) {
    if (this.rows.length && input.versionCode <= this.rows[0].versionCode) return undefined;
    const row = Object.assign({}, input, {
      id: randomUUID(),
      publishedBy: adminId,
      publishedAt: new Date(),
      withdrawnAt: null,
    });
    this.rows.unshift(row);
    return row;
  }
  async withdraw(id: string) {
    const row = this.rows.find((row) => row.id === id);
    if (row) row.withdrawnAt ??= new Date();
    return row;
  }
}

// pg returns bigint as text. Publication limits size to safe JS integers.
const columns = `id, version_code AS "versionCode", version_name AS "versionName",
  min_version_code AS "minVersionCode", sha256, size::float8 AS size, download_url AS "downloadUrl",
  notes, published_by AS "publishedBy", published_at AS "publishedAt", withdrawn_at AS "withdrawnAt"`;

export class PostgresReleases implements ReleaseRepository {
  constructor(private readonly db: SqlDatabase) {}
  async latest() {
    return (
      await this.db.query<Release>(
        `SELECT ${columns} FROM admin.app_releases WHERE withdrawn_at IS NULL ORDER BY version_code DESC LIMIT 1`,
      )
    )[0];
  }
  list() {
    return this.db.query<Release>(`SELECT ${columns} FROM admin.app_releases ORDER BY version_code DESC`);
  }
  publish(input: ReleaseAttributes, adminId: string) {
    return this.db.transaction(async (tx) => {
      // Serialize writers before checking the maximum, including withdrawn releases.
      await tx.query('LOCK TABLE admin.app_releases IN SHARE ROW EXCLUSIVE MODE');
      const rows = await tx.query<Release>(
        `INSERT INTO admin.app_releases
        (id,version_code,version_name,min_version_code,sha256,size,download_url,notes,published_by)
        SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9
        WHERE NOT EXISTS (SELECT 1 FROM admin.app_releases WHERE version_code >= $2)
        RETURNING ${columns}`,
        [
          randomUUID(),
          input.versionCode,
          input.versionName,
          input.minVersionCode,
          input.sha256,
          input.size,
          input.downloadUrl,
          input.notes,
          adminId,
        ],
      );
      return rows[0];
    });
  }
  async withdraw(id: string) {
    return (
      await this.db.query<Release>(
        `UPDATE admin.app_releases SET withdrawn_at = COALESCE(withdrawn_at,now()) WHERE id = $1 RETURNING ${columns}`,
        [id],
      )
    )[0];
  }
}
