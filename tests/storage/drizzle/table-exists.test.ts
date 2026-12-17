import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import { TokenStatus } from '../../../src/domain/enums/token-status';
import { createDrizzleStorage } from '../../../src/infrastructure/storage/drizzle';
import type { DrizzleConnection } from '../../../src/infrastructure/storage/drizzle/client';
import { drizzleTableExists } from '../../../src/infrastructure/storage/drizzle/table-exists';
import { tokenVaultFor } from '../../helpers/token-vault';

const connectionString = process.env.SISP_TEST_POSTGRES_URL || undefined;
const SCHEMA_NAME = `sisp_drizzle_mixed_case_${process.pid}`;
const MIXED_CASE_TABLES = { ...DEFAULT_TABLES, tokens: 'Sisp_Tokens' };
const SHADOW_SCHEMA = `sisp_drizzle_shadow_${process.pid}`;
const TABLES_SCHEMA = `sisp_drizzle_behind_${process.pid}`;

function connectionReturning(
  dialect: DrizzleConnection['dialect'],
  result: unknown,
): DrizzleConnection {
  return {
    dialect,
    inTransaction: false,
    queue: null,
    db: { execute: async () => result } as unknown as DrizzleConnection['db'],
  };
}

describe('drizzleTableExists result shapes', () => {
  it.each([
    ['mysql2 [rows, fields]', 'mysql', [[{ TABLE_NAME: 'sisp_tokens' }], []], true],
    ['mysql2 without rows', 'mysql', [[], []], false],
    ['node-postgres { rows }', 'postgresql', { rows: [{ found: 1 }] }, true],
    ['node-postgres without rows', 'postgresql', { rows: [] }, false],
    ['postgres-js row array', 'postgresql', [{ found: 1 }], true],
  ] as const)('reads %s', async (_shape, dialect, result, exists) => {
    expect(await drizzleTableExists(connectionReturning(dialect, result), 'sisp_tokens')).toBe(
      exists,
    );
  });
});

describe.skipIf(connectionString === undefined)('drizzleTableExists on PostgreSQL', () => {
  it('finds and rotates a tokens table whose configured name has capitals', async () => {
    const admin = new Pool({ connectionString, max: 1 });
    const pool = new Pool({ connectionString, max: 4, options: `-c search_path=${SCHEMA_NAME}` });
    const storageWith = (current: string, previous: string[] = []) =>
      createDrizzleStorage(
        drizzle(pool),
        MIXED_CASE_TABLES,
        { current, previous },
        {
          dialect: 'postgresql',
          autoMigrate: true,
        },
      );

    await admin.query(`drop schema if exists "${SCHEMA_NAME}" cascade`);
    await admin.query(`create schema "${SCHEMA_NAME}"`);

    try {
      const seeding = storageWith('mixed-case-old-key');
      await seeding.migrate?.();

      const sealed = tokenVaultFor({ current: 'mixed-case-old-key' }).seal('123456789');
      const token = await seeding.tokens.create({
        pos_id: '90051',
        owner_reference: 'customer-1',
        minimum_amount_cents: 100,
        status: TokenStatus.Active,
        enrollment_merchant_ref: 'R-MIXED-CASE',
        enrollment_merchant_session: 'S-MIXED-CASE',
        token: sealed.ciphertext,
        token_hash: sealed.hash,
      });
      const rotating = storageWith('mixed-case-new-key', ['mixed-case-old-key']);

      expect(
        await drizzleTableExists(
          { db: drizzle(pool) as never, dialect: 'postgresql', inTransaction: false, queue: null },
          'Sisp_Tokens',
        ),
      ).toBe(true);
      expect(
        await rotating.maintenance.reencryptBatch({
          table: 'tokens',
          columns: [{ name: 'token', lookupHashColumn: 'token_hash' }],
          afterId: 0,
          limit: 10,
        }),
      ).toMatchObject({ processed: 1, rewritten: 1 });
      expect((await rotating.tokens.findById(token.id))?.token_hash).toBe(
        tokenVaultFor({ current: 'mixed-case-new-key' }).hash('123456789'),
      );
    } finally {
      await pool.end();
      await admin.query(`drop schema if exists "${SCHEMA_NAME}" cascade`);
      await admin.end();
    }
  }, 60_000);

  it('finds the tables the search path resolves when they sit behind its first schema', async () => {
    const admin = new Pool({ connectionString, max: 1 });
    const pool = new Pool({
      connectionString,
      max: 4,
      options: `-c search_path=${SHADOW_SCHEMA},${TABLES_SCHEMA}`,
    });
    const connection: DrizzleConnection = {
      db: drizzle(pool) as never,
      dialect: 'postgresql',
      inTransaction: false,
      queue: null,
    };

    await admin.query(`drop schema if exists "${SHADOW_SCHEMA}" cascade`);
    await admin.query(`drop schema if exists "${TABLES_SCHEMA}" cascade`);
    await admin.query(`create schema "${TABLES_SCHEMA}"`);

    try {
      const storage = createDrizzleStorage(
        drizzle(pool),
        DEFAULT_TABLES,
        { current: 'search-path-key' },
        { dialect: 'postgresql', autoMigrate: true },
      );
      await storage.migrate?.();
      await admin.query(`create schema "${SHADOW_SCHEMA}"`);
      await admin.query(`create view "${TABLES_SCHEMA}".sisp_token_view as select 1 as id`);
      await admin.query(
        `create index sisp_token_index on "${TABLES_SCHEMA}".${DEFAULT_TABLES.tokens} (id)`,
      );

      expect(await drizzleTableExists(connection, DEFAULT_TABLES.tokens)).toBe(true);
      expect(await drizzleTableExists(connection, 'sisp_token_view')).toBe(false);
      expect(await drizzleTableExists(connection, 'sisp_token_index')).toBe(false);
      expect(await drizzleTableExists(connection, 'sisp_missing_table')).toBe(false);
    } finally {
      await pool.end();
      await admin.query(`drop schema if exists "${SHADOW_SCHEMA}" cascade`);
      await admin.query(`drop schema if exists "${TABLES_SCHEMA}" cascade`);
      await admin.end();
    }
  }, 60_000);
});
