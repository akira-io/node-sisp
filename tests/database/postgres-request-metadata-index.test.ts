import knexFactory, { type Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES, type SispTables } from '../../src/application/config';
import {
  MIGRATIONS_TABLE,
  runMigrations,
} from '../../src/infrastructure/storage/knex/auto-migrate';

const connectionString = process.env.SISP_TEST_POSTGRES_URL;

const MIGRATION = '0008_add_request_metadata_created_at_index';

const INDEX = 'sisp_request_metadata_created_at_index';

const LONG_TABLES: SispTables = {
  ...DEFAULT_TABLES,
  requestMetadata: 'sisp_request_metadata_kept_for_the_audit_department',
};

describe.skipIf(connectionString === undefined)(
  'migration 0008 on postgres',
  { timeout: 60_000 },
  () => {
    const schema = `sisp_metadata_index_${process.pid}`;
    let db: Knex;

    async function createdAtIndexes(table = DEFAULT_TABLES.requestMetadata): Promise<string[]> {
      const result = await db.raw(
        `select index_class.relname as name
           from pg_index
           join pg_class table_class on table_class.oid = pg_index.indrelid
           join pg_class index_class on index_class.oid = pg_index.indexrelid
           join pg_namespace on pg_namespace.oid = table_class.relnamespace
           join pg_attribute on pg_attribute.attrelid = table_class.oid
                            and pg_attribute.attnum = pg_index.indkey[0]
          where pg_namespace.nspname = current_schema()
            and table_class.relname = ?
            and pg_index.indnkeyatts = 1
            and pg_attribute.attname = 'created_at'`,
        [table],
      );

      return result.rows.map((row: { name: string }) => row.name);
    }

    async function migrateWithoutTheCreatedAtIndex(tables = DEFAULT_TABLES): Promise<void> {
      await runMigrations(db, tables);

      for (const index of await createdAtIndexes(tables.requestMetadata)) {
        await db.raw('drop index ??', [index]);
      }

      await db(MIGRATIONS_TABLE).where('name', MIGRATION).del();
    }

    beforeEach(async () => {
      db = knexFactory({ client: 'pg', connection: connectionString, searchPath: [schema] });
      await db.raw('drop schema if exists ?? cascade', [schema]);
      await db.raw('create schema ??', [schema]);
    });

    afterEach(async () => {
      await db?.raw('drop schema if exists ?? cascade', [schema]);
      await db?.destroy();
    });

    it('records the migration when the index was built by hand beforehand', async () => {
      await migrateWithoutTheCreatedAtIndex();
      await db.raw('create index ?? on ?? (created_at)', [INDEX, DEFAULT_TABLES.requestMetadata]);

      expect(await runMigrations(db, DEFAULT_TABLES)).toEqual([MIGRATION]);
      expect(await createdAtIndexes()).toEqual([INDEX]);
    });

    it('accepts a valid created_at index under another name', async () => {
      await migrateWithoutTheCreatedAtIndex();
      await db.raw('create index ?? on ?? (created_at)', [
        'metadata_by_creation',
        DEFAULT_TABLES.requestMetadata,
      ]);

      expect(await runMigrations(db, DEFAULT_TABLES)).toEqual([MIGRATION]);
      expect(await createdAtIndexes()).toEqual(['metadata_by_creation']);
    });

    it('recognises the index of a table whose index name postgres truncated', async () => {
      await migrateWithoutTheCreatedAtIndex(LONG_TABLES);
      await db.raw('create index ?? on ?? (created_at)', [
        `${LONG_TABLES.requestMetadata}_created_at_index`,
        LONG_TABLES.requestMetadata,
      ]);

      expect(await runMigrations(db, LONG_TABLES)).toEqual([MIGRATION]);
      expect(await createdAtIndexes(LONG_TABLES.requestMetadata)).toHaveLength(1);
    });

    it('refuses to record the migration over an invalid index', async () => {
      await migrateWithoutTheCreatedAtIndex();
      const createdAt = new Date('2026-12-01T00:00:00Z');
      await db(DEFAULT_TABLES.requestMetadata).insert([
        { ip_address: '127.0.0.1', created_at: createdAt },
        { ip_address: '127.0.0.2', created_at: createdAt },
      ]);
      await expect(
        db.raw('create unique index concurrently ?? on ?? (created_at)', [
          INDEX,
          DEFAULT_TABLES.requestMetadata,
        ]),
      ).rejects.toThrow();

      await expect(runMigrations(db, DEFAULT_TABLES)).rejects.toThrow(
        `Index "${INDEX}" on ${DEFAULT_TABLES.requestMetadata}(created_at) is not valid yet`,
      );
      expect(await db(MIGRATIONS_TABLE).where('name', MIGRATION)).toEqual([]);
    });

    it('builds its own index next to a partial one', async () => {
      await migrateWithoutTheCreatedAtIndex();
      await db.raw('create index ?? on ?? (created_at) where is_vpn', [
        'recent_vpn_metadata',
        DEFAULT_TABLES.requestMetadata,
      ]);

      expect(await runMigrations(db, DEFAULT_TABLES)).toEqual([MIGRATION]);
      expect((await createdAtIndexes()).sort()).toEqual(['recent_vpn_metadata', INDEX].sort());
    });

    it('names the conflict when its index name holds another definition', async () => {
      await migrateWithoutTheCreatedAtIndex();
      await db.raw('create index ?? on ?? (created_at, id)', [
        INDEX,
        DEFAULT_TABLES.requestMetadata,
      ]);

      await expect(runMigrations(db, DEFAULT_TABLES)).rejects.toThrow(
        `Index "${INDEX}" already exists on ${DEFAULT_TABLES.requestMetadata} but is not a plain index on created_at`,
      );
      expect(await db(MIGRATIONS_TABLE).where('name', MIGRATION)).toEqual([]);
    });

    it('creates the index when there is none', async () => {
      await migrateWithoutTheCreatedAtIndex();

      expect(await runMigrations(db, DEFAULT_TABLES)).toEqual([MIGRATION]);
      expect(await createdAtIndexes()).toEqual([INDEX]);
    });
  },
);
