import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle as drizzleSqlite } from 'drizzle-orm/better-sqlite3';
import { drizzle as drizzlePostgres } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../src/application/config';
import { createSisp } from '../../src/application/create-sisp';
import type { PayloadCipherKeys, SispStorage } from '../../src/core/contracts/storage';
import { createDrizzleStorage } from '../../src/infrastructure/storage/drizzle';

const OLD_KEYS: PayloadCipherKeys = { current: 'drizzle-old-key' };
const ROTATION_KEYS: PayloadCipherKeys = {
  current: 'drizzle-new-key',
  previous: ['drizzle-old-key'],
};
const connectionString = process.env.SISP_TEST_POSTGRES_URL || undefined;
const SCHEMA_NAME = `sisp_drizzle_no_tokens_${process.pid}`;
const dir = mkdtempSync(join(tmpdir(), 'sisp-drizzle-no-tokens-'));

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function rotateWithoutTokensTable(
  storageWith: (keys: PayloadCipherKeys) => SispStorage,
  dropTokens: () => Promise<void>,
) {
  const seeding = storageWith(OLD_KEYS);

  await seeding.migrate?.();
  await seeding.transactions.create({
    merchantRef: 'REF-DRIZZLE-NT',
    merchantSession: 'SES-DRIZZLE-NT',
    amount: 1000,
    payload: { posID: '90051' },
  });
  await dropTokens();

  const sisp = await createSisp({
    posId: '90051',
    posAutCode: 'code',
    sandbox: true,
    storage: storageWith(ROTATION_KEYS),
  });

  try {
    return await sisp.rotateEncryptionKey({ batch: 10 });
  } finally {
    await sisp.destroy();
  }
}

describe('rotating the key on a Drizzle storage without sisp_tokens', () => {
  it('skips the missing table on sqlite and rotates the others', async () => {
    const filename = join(dir, 'no-tokens.db');
    const result = await rotateWithoutTokensTable(
      (keys) =>
        createDrizzleStorage(drizzleSqlite(new Database(filename)), DEFAULT_TABLES, keys, {
          dialect: 'sqlite',
          autoMigrate: true,
        }),
      async () => {
        const raw = new Database(filename);
        raw.exec(`drop table ${DEFAULT_TABLES.tokens}`);
        raw.close();
      },
    );

    expect(result).toMatchObject({ rewritten: 1, unreadable: 0, stoppedEarly: false });
  });

  it.skipIf(connectionString === undefined)(
    'skips the missing table on PostgreSQL and rotates the others',
    async () => {
      const admin = new Pool({ connectionString, max: 1 });
      const pool = new Pool({ connectionString, max: 4, options: `-c search_path=${SCHEMA_NAME}` });

      await admin.query(`drop schema if exists "${SCHEMA_NAME}" cascade`);
      await admin.query(`create schema "${SCHEMA_NAME}"`);

      try {
        const result = await rotateWithoutTokensTable(
          (keys) =>
            createDrizzleStorage(drizzlePostgres(pool), DEFAULT_TABLES, keys, {
              dialect: 'postgresql',
              autoMigrate: true,
            }),
          async () => {
            await pool.query(`drop table ${DEFAULT_TABLES.tokens}`);
          },
        );

        expect(result).toMatchObject({ rewritten: 1, unreadable: 0, stoppedEarly: false });
      } finally {
        await pool.end();
        await admin.query(`drop schema if exists "${SCHEMA_NAME}" cascade`);
        await admin.end();
      }
    },
    60_000,
  );
});
