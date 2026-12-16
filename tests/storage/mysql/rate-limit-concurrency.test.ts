import { randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/mysql2';
import knexFactory from 'knex';
import mysql from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import type { SispStorage } from '../../../src/core/contracts/storage';
import { createDrizzleStorage } from '../../../src/infrastructure/storage/drizzle';
import { runMigrations } from '../../../src/infrastructure/storage/knex/auto-migrate';
import { KnexStorage } from '../../../src/infrastructure/storage/knex/knex-storage';

const url = process.env.SISP_TEST_MYSQL_URL;

describe.skipIf(url === undefined)('rate limits under REPEATABLE READ', () => {
  const database = `sisp_rate_limit_${randomBytes(8).toString('hex')}`;
  let admin: mysql.Connection | undefined;
  let created = false;
  let isolatedUrl: string;
  let migrator: ReturnType<typeof knexFactory>;
  let pool: mysql.Pool | undefined;
  let drizzleStorage: SispStorage;

  beforeAll(async () => {
    const isolated = new URL(url as string);
    admin = await mysql.createConnection(isolated.href);
    await admin.query('CREATE DATABASE ??', [database]);
    created = true;
    isolated.pathname = `/${database}`;
    isolatedUrl = isolated.href;

    migrator = knexFactory({ client: 'mysql2', connection: isolatedUrl });
    await runMigrations(migrator, DEFAULT_TABLES);

    pool = mysql.createPool({ uri: isolatedUrl, connectionLimit: 4 });
    drizzleStorage = createDrizzleStorage(drizzle(pool), DEFAULT_TABLES, 'app-key', {
      dialect: 'mysql',
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await Promise.all([pool?.end(), migrator?.destroy()]);
    } finally {
      try {
        if (created) await admin?.query('DROP DATABASE ??', [database]);
      } finally {
        await admin?.end();
      }
    }
  });

  it('counts both hits when two transactions create the same row at once', async () => {
    const knexStorage = await KnexStorage.create(
      { client: 'mysql2', connection: isolatedUrl, autoMigrate: false },
      DEFAULT_TABLES,
      'app-key',
    );

    try {
      const identifier = `concurrent-${process.hrtime.bigint()}`;
      const params = { identifier, limitType: 'ip', limit: 10, windowSeconds: 60 };

      const [first, second] = await Promise.all([
        knexStorage.rateLimits.hit(params),
        knexStorage.rateLimits.hit(params),
      ]);

      expect(first).toBe(false);
      expect(second).toBe(false);

      const rows = await migrator(DEFAULT_TABLES.rateLimits)
        .where({ identifier, limit_type: 'ip', context: '' })
        .select('hits');

      expect(rows).toHaveLength(1);
      expect(Number(rows[0]?.hits)).toBe(2);
    } finally {
      await knexStorage.destroy();
    }
  });

  it('persists timestamped checkout and callback records in strict mode', async () => {
    const storage = await KnexStorage.create(
      { client: 'mysql2', connection: isolatedUrl, autoMigrate: false },
      DEFAULT_TABLES,
      'app-key',
    );

    try {
      const [modes] = await migrator.raw('SELECT @@SESSION.sql_mode AS sql_mode');
      expect(modes[0]?.sql_mode).toMatch(/STRICT_(TRANS|ALL)_TABLES/);
      const reference = `strict-${process.hrtime.bigint()}`;
      const transaction = await storage.transactions.create({
        merchantRef: reference,
        merchantSession: reference,
        amount: 100,
      });
      const attempt = await storage.transactionAttempts.createFromTransaction(transaction);
      await storage.invoices.createForTransaction(transaction);
      await storage.paymentIntents.reserve(reference);
      await storage.paymentIntents.submit(reference, transaction.id);
      await storage.requestMetadata.create({
        transaction_id: transaction.id,
        ip_address: '203.0.113.42',
      });
      const callbackTime = '2025-01-01T12:00:00.000Z';
      const updated = await storage.transactionAttempts.update(attempt.id, {
        status: 'completed',
        callback_received_at: callbackTime,
      });
      expect(new Date(updated.callback_received_at ?? '').toISOString()).toBe(callbackTime);
      await storage.transactions.update(transaction.id, { status: 'completed' });
      expect(await storage.transactions.findById(transaction.id)).toMatchObject({
        status: 'completed',
      });
      expect(await storage.transactionLogs.listByTransaction(transaction.id)).toHaveLength(1);
    } finally {
      await storage.destroy();
    }
  });

  it('counts both hits on the drizzle adapter too', async () => {
    const identifier = `concurrent-drizzle-${process.hrtime.bigint()}`;
    const params = { identifier, limitType: 'ip', limit: 10, windowSeconds: 60 };

    const [first, second] = await Promise.all([
      drizzleStorage.rateLimits.hit(params),
      drizzleStorage.rateLimits.hit(params),
    ]);

    expect(first).toBe(false);
    expect(second).toBe(false);

    const rows = await migrator(DEFAULT_TABLES.rateLimits)
      .where({ identifier, limit_type: 'ip', context: '' })
      .select('hits');

    expect(rows).toHaveLength(1);
    expect(Number(rows[0]?.hits)).toBe(2);
  });
});
