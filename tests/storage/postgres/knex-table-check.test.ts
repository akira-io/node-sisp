import knexFactory, { type Knex } from 'knex';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import type { ReencryptSpec } from '../../../src/core/contracts/maintenance';
import { runMigrations } from '../../../src/infrastructure/storage/knex/auto-migrate';
import { PayloadCipher } from '../../../src/infrastructure/storage/knex/encryption';
import { KnexStorage } from '../../../src/infrastructure/storage/knex/knex-storage';
import { Maintenance } from '../../../src/infrastructure/storage/knex/models/maintenance';
import { CONTRACT_APP_KEY } from '../contract/types';

const connectionString = process.env.SISP_TEST_POSTGRES_URL || undefined;
const SHADOW_SCHEMA = `sisp_knex_shadow_${process.pid}`;
const TABLES_SCHEMA = `sisp_knex_behind_${process.pid}`;
const SEARCH_PATH = `-c search_path=${SHADOW_SCHEMA},${TABLES_SCHEMA}`;
const MIXED_CASE_TABLES = { ...DEFAULT_TABLES, tokens: 'Sisp_Tokens' };
const TOKENS_SPEC: ReencryptSpec = {
  table: 'tokens',
  columns: [{ name: 'token', lookupHashColumn: 'token_hash' }],
  afterId: 0,
  limit: 10,
};

describe.skipIf(connectionString === undefined)(
  'the knex rotation table check on PostgreSQL',
  () => {
    let admin: Pool;
    let db: Knex;

    beforeAll(async () => {
      admin = new Pool({ connectionString, max: 1 });

      await admin.query(`drop schema if exists "${SHADOW_SCHEMA}" cascade`);
      await admin.query(`drop schema if exists "${TABLES_SCHEMA}" cascade`);
      await admin.query(`create schema "${TABLES_SCHEMA}"`);

      db = knexFactory({ client: 'pg', connection: { connectionString, options: SEARCH_PATH } });

      await runMigrations(db, MIXED_CASE_TABLES);
      await admin.query(`create schema "${SHADOW_SCHEMA}"`);
      await admin.query(`create view "${TABLES_SCHEMA}".sisp_token_view as select 1 as id`);
      await admin.query(`create index sisp_token_index on "${TABLES_SCHEMA}"."Sisp_Tokens" (id)`);
    }, 60_000);

    afterAll(async () => {
      await db?.destroy();
      await admin.query(`drop schema if exists "${SHADOW_SCHEMA}" cascade`);
      await admin.query(`drop schema if exists "${TABLES_SCHEMA}" cascade`);
      await admin.end();
    });

    function hasTokensTable(tokens: string): Promise<boolean> {
      return new Maintenance(
        db,
        { ...DEFAULT_TABLES, tokens },
        new PayloadCipher(CONTRACT_APP_KEY),
      ).hasTable(TOKENS_SPEC);
    }

    it('finds a table with capitals that sits behind the first schema of the search path', async () => {
      expect(await hasTokensTable('Sisp_Tokens')).toBe(true);
    });

    it('accepts neither a view, an index nor a missing name', async () => {
      expect(await hasTokensTable('sisp_token_view')).toBe(false);
      expect(await hasTokensTable('sisp_token_index')).toBe(false);
      expect(await hasTokensTable('sisp_missing_table')).toBe(false);
    });

    it('rotates the rows of a table the search path resolves past its first schema', async () => {
      const storage = await KnexStorage.create(
        {
          client: 'pg',
          connection: { connectionString, options: SEARCH_PATH },
          autoMigrate: false,
        },
        MIXED_CASE_TABLES,
        CONTRACT_APP_KEY,
      );

      try {
        const created = await storage.transactions.create({
          merchantRef: 'REF-KNEX-SEARCH-PATH',
          merchantSession: 'SES-KNEX-SEARCH-PATH',
          amount: 100,
          payload: { posID: '90051' },
        });

        expect(
          await storage.maintenance.reencryptBatch({
            table: 'transactions',
            columns: [{ name: 'payload' }],
            afterId: created.id - 1,
            limit: 1,
          }),
        ).toMatchObject({ processed: 1, current: 1 });
      } finally {
        await storage.destroy();
      }
    }, 30_000);
  },
);
