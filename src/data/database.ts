import { Logger } from '@nestjs/common';
import type { AdminConfig } from './config.js';
import { CATEGORIES, VARIANTS } from '../catalog/catalog.js';

export interface SqlDatabase {
  query<T = Record<string, unknown>>(statement: string, params?: readonly unknown[]): Promise<T[]>;
  transaction<T>(work: (db: SqlDatabase) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// Only the Kysely operations used by this adapter are required by the repository ports.
interface KyselyConnection {
  executeQuery<T>(query: unknown): Promise<{ rows: T[] }>;
  transaction(): { execute<T>(work: (db: KyselyConnection) => Promise<T>): Promise<T> };
  destroy(): Promise<void>;
}
interface KyselyModule {
  Kysely: new (config: { dialect: unknown }) => KyselyConnection;
  PostgresDialect: new (config: { pool: unknown }) => unknown;
  CompiledQuery: { raw(text: string, params: readonly unknown[]): unknown };
  Migrator: new (config: { db: KyselyConnection; provider: { getMigrations(): Promise<Record<string, { up(db: KyselyConnection): Promise<void> }>> }; migrationTableSchema: string }) => {
    migrateToLatest(): Promise<{ error?: unknown }>;
  };
}
interface PgModule { Pool: new (config: NonNullable<AdminConfig['postgres']> & { connectionTimeoutMillis: number; query_timeout: number }) => { on(event: 'error', listener: () => void): void } }

export async function openDatabase(config: NonNullable<AdminConfig['postgres']>): Promise<SqlDatabase> {
  // Loading the database adapter only for postgres lets local memory tests run without a database.
  const kyselyName = 'kysely', pgName = 'pg';
  const kysely = await import(kyselyName) as KyselyModule;
  const pg = await import(pgName) as PgModule;
  const pool = new pg.Pool({ ...config, connectionTimeoutMillis: 5000, query_timeout: 10000 });
  pool.on('error', () => new Logger('Database').warn('Idle database connection failed'));
  const connection = new kysely.Kysely({ dialect: new kysely.PostgresDialect({ pool }) });
  const wrap = (db: KyselyConnection): SqlDatabase => ({
    async query<T>(text: string, params: readonly unknown[] = []) {
      return (await db.executeQuery<T>(kysely.CompiledQuery.raw(text, params))).rows;
    },
    transaction: (work) => db.transaction().execute((tx) => work(wrap(tx))),
    close: () => db.destroy(),
  });
  const database = wrap(connection);
  try {
    await database.query('CREATE SCHEMA IF NOT EXISTS admin');
    const migrator = new kysely.Migrator({
      db: connection, migrationTableSchema: 'admin',
      provider: { getMigrations: async () => ({
        '001_initial': { up: async (db) => migrate(wrap(db)) },
        // The variant typed at registration, used until the contributor's first recording.
        '002_declared_variant': { up: async (db) => { await wrap(db).query('ALTER TABLE admin.contributor_profiles ADD COLUMN variant_code text'); } },
        '003_app_releases': { up: async (db) => {
          await wrap(db).query(`CREATE TABLE admin.app_releases (
            id uuid PRIMARY KEY,
            version_code integer NOT NULL UNIQUE CHECK (version_code > 0),
            version_name text NOT NULL CHECK (length(version_name) BETWEEN 1 AND 40),
            min_version_code integer NOT NULL CHECK (min_version_code BETWEEN 0 AND version_code),
            sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
            size bigint NOT NULL CHECK (size > 0),
            download_url text NOT NULL,
            notes text NOT NULL CHECK (length(notes) <= 1000),
            published_by uuid NOT NULL,
            published_at timestamptz NOT NULL DEFAULT now(),
            withdrawn_at timestamptz
          )`);
        } },
      }) },
    });
    const { error } = await migrator.migrateToLatest();
    if (error) throw new Error('Database migration failed');
    return database;
  } catch {
    await database.close();
    throw new Error('Database initialization failed');
  }
}

async function migrate(db: SqlDatabase) {
  const migration = `CREATE TABLE admin.people (
    id uuid PRIMARY KEY, full_name text NOT NULL, roles text[] NOT NULL, status text NOT NULL,
    user_version integer NOT NULL, default_variant text, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
  );
  CREATE TABLE admin.specialist_profiles (
    person_id uuid PRIMARY KEY, institution text NOT NULL, variants text[] NOT NULL, institutional_email text
  );
  CREATE TABLE admin.contributor_profiles (
    person_id uuid PRIMARY KEY, community text NOT NULL, age_years integer, gender text
  );
  CREATE TABLE admin.variants (code text PRIMARY KEY, label text NOT NULL, region text, sort_order integer NOT NULL);
  CREATE TABLE admin.categories (code text PRIMARY KEY, label text NOT NULL, sort_order integer NOT NULL);
  CREATE TABLE admin.contributions (
    id uuid PRIMARY KEY, contributor_id uuid NOT NULL, variant_code text NOT NULL, category_code text NOT NULL,
    created_at timestamptz NOT NULL, submitted_at timestamptz, deleted_at timestamptz,
    takes integer[] NOT NULL DEFAULT '{}'
  );
  CREATE INDEX contributions_owner ON admin.contributions(contributor_id, created_at DESC);
  CREATE TABLE admin.verdicts (
    contribution_id uuid NOT NULL, take_number integer NOT NULL CHECK (take_number BETWEEN 1 AND 3), verdict text NOT NULL CHECK (verdict IN ('CORRECT','INCORRECT')),
    specialist_id uuid NOT NULL, decided_at timestamptz NOT NULL, PRIMARY KEY(contribution_id,take_number)
  );
  CREATE TABLE admin.review_state (
    contribution_id uuid PRIMARY KEY, closed_at timestamptz, correction_requested_at timestamptz
  );
  CREATE TABLE admin.assignments (
    contributor_id uuid PRIMARY KEY, specialist_id uuid, version integer NOT NULL, updated_at timestamptz NOT NULL
  );
  CREATE TABLE admin.processed_events (event_id uuid PRIMARY KEY);
  CREATE TABLE admin.assignment_outbox (
    seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, event_id uuid UNIQUE NOT NULL,
    contributor_id uuid NOT NULL, payload jsonb NOT NULL, created_at timestamptz NOT NULL, published_at timestamptz
  );
  CREATE INDEX assignment_pending ON admin.assignment_outbox(seq) WHERE published_at IS NULL;`;
  for (const statement of migration.split(';').filter((statement) => statement.trim())) await db.query(statement);
  for (const [index, variant] of VARIANTS.entries()) await db.query('INSERT INTO admin.variants VALUES ($1,$2,$3,$4)', [variant.code, variant.label, variant.region, index]);
  for (const [index, category] of CATEGORIES.entries()) await db.query('INSERT INTO admin.categories VALUES ($1,$2,$3)', [category.code, category.label, index]);
}
export const DATABASE = Symbol('Database');
