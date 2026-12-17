import { drizzle } from 'drizzle-orm/node-postgres';
import knexFactory, { type Knex } from 'knex';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import type { SispStorage } from '../../../src/core/contracts/storage';
import { createDrizzleStorage } from '../../../src/infrastructure/storage/drizzle';
import { runMigrations } from '../../../src/infrastructure/storage/knex/auto-migrate';
import { KnexStorage } from '../../../src/infrastructure/storage/knex/knex-storage';
import { whileRowLocked } from '../contract/lock-probe';
import { CONTRACT_APP_KEY } from '../contract/types';
import { postgresLockProbe } from './row-lock';

const connectionString = process.env.SISP_TEST_POSTGRES_URL || undefined;
const SCHEMA_NAME = `sisp_lock_${process.pid}`;
const SEARCH_PATH = `-c search_path=${SCHEMA_NAME}`;

async function seed(storage: SispStorage, tag: string): Promise<number> {
  const created = await storage.transactions.create({
    merchantRef: `REF-${tag}`,
    merchantSession: `SES-${tag}`,
    amount: 100,
    payload: { posID: '90051' },
  });

  return created.id;
}

describe.skipIf(connectionString === undefined)('the rekey locked read on postgres', () => {
  let admin: Pool;
  let migrator: Knex;
  let pool: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString, max: 1 });

    await admin.query(`drop schema if exists "${SCHEMA_NAME}" cascade`);
    await admin.query(`create schema "${SCHEMA_NAME}"`);

    migrator = knexFactory({
      client: 'pg',
      connection: { connectionString, options: SEARCH_PATH },
    });

    await runMigrations(migrator, DEFAULT_TABLES);

    pool = new Pool({ connectionString, max: 4, options: SEARCH_PATH });
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
    await migrator?.destroy();
    await admin.query(`drop schema if exists "${SCHEMA_NAME}" cascade`);
    await admin.end();
  });

  it('makes the knex rotation wait for a lock another transaction holds', async () => {
    const storage = await KnexStorage.create(
      {
        client: 'pg',
        connection: { connectionString, options: SEARCH_PATH },
        autoMigrate: false,
      },
      DEFAULT_TABLES,
      CONTRACT_APP_KEY,
    );

    try {
      const id = await seed(storage, 'PG-LOCK-KNEX');

      const { waitedOnLock, result } = await whileRowLocked(
        postgresLockProbe(pool),
        DEFAULT_TABLES.transactions,
        id,
        () =>
          storage.maintenance.reencryptBatch({
            table: 'transactions',
            columns: [{ name: 'payload' }],
            afterId: id - 1,
            limit: 1,
          }),
      );

      expect(waitedOnLock).toBe(true);
      expect(result).toMatchObject({ processed: 1, current: 1 });
    } finally {
      await storage.destroy();
    }
  }, 30_000);

  it('makes the drizzle rotation wait for a lock another transaction holds', async () => {
    const storage = createDrizzleStorage(drizzle(pool), DEFAULT_TABLES, CONTRACT_APP_KEY, {
      dialect: 'postgresql',
    });
    const id = await seed(storage, 'PG-LOCK-DRIZZLE');

    const { waitedOnLock, result } = await whileRowLocked(
      postgresLockProbe(pool),
      DEFAULT_TABLES.transactions,
      id,
      () =>
        storage.maintenance.reencryptBatch({
          table: 'transactions',
          columns: [{ name: 'payload' }],
          afterId: id - 1,
          limit: 1,
        }),
    );

    expect(waitedOnLock).toBe(true);
    expect(result).toMatchObject({ processed: 1, current: 1 });
  }, 30_000);
});
