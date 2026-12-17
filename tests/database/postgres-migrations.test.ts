import knexFactory, { type Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../src/application/config';
import {
  MIGRATIONS_TABLE,
  runMigrations,
} from '../../src/infrastructure/storage/knex/auto-migrate';

const connectionString = process.env.SISP_TEST_POSTGRES_URL;

const POSTGRES_TIMEOUT = 30_000;

describe.skipIf(connectionString === undefined)('postgres migrations', () => {
  let db: Knex;

  beforeEach(async () => {
    db = knexFactory({ client: 'pg', connection: connectionString });

    const tables = [...Object.values(DEFAULT_TABLES), MIGRATIONS_TABLE];

    for (const table of tables) {
      await db.raw(`drop table if exists ?? cascade`, [table]);
    }
  }, POSTGRES_TIMEOUT);

  afterEach(async () => {
    await db?.destroy();
  });

  it(
    'runs every migration against an empty database',
    async () => {
      const ran = await runMigrations(db, DEFAULT_TABLES);

      expect(ran.length).toBeGreaterThan(0);
      expect(await db.schema.hasTable(DEFAULT_TABLES.transactions)).toBe(true);
      expect(await db.schema.hasTable(DEFAULT_TABLES.rateLimits)).toBe(true);
    },
    POSTGRES_TIMEOUT,
  );

  it(
    'adds the nullable request hash and POS ID columns',
    async () => {
      const ran = await runMigrations(db, DEFAULT_TABLES);

      expect(ran).toEqual(
        expect.arrayContaining([
          '0006_add_payment_intent_request_hash',
          '0007_add_transaction_pos_id',
        ]),
      );
      expect(await db(DEFAULT_TABLES.paymentIntents).columnInfo('request_hash')).toMatchObject({
        type: 'character varying',
        maxLength: 64,
        nullable: true,
      });
      expect(await db(DEFAULT_TABLES.transactions).columnInfo('pos_id')).toMatchObject({
        type: 'character varying',
        maxLength: 32,
        nullable: true,
      });
    },
    POSTGRES_TIMEOUT,
  );

  it(
    'adds the nullable service-payment reference columns',
    async () => {
      const ran = await runMigrations(db, DEFAULT_TABLES);
      expect(ran).toContain('0009_add_transaction_service_payment_reference');
      expect(await db(DEFAULT_TABLES.transactions).columnInfo('entity_code')).toMatchObject({
        type: 'character varying',
        maxLength: 5,
        nullable: true,
      });
      expect(await db(DEFAULT_TABLES.transactions).columnInfo('reference_number')).toMatchObject({
        type: 'character varying',
        maxLength: 9,
        nullable: true,
      });
    },
    POSTGRES_TIMEOUT,
  );

  it(
    'adds the tokenized flag as a non-null boolean defaulting to false',
    async () => {
      const ran = await runMigrations(db, DEFAULT_TABLES);
      expect(ran).toContain('0010_add_transaction_tokenized');
      expect(await db(DEFAULT_TABLES.transactions).columnInfo('tokenized')).toMatchObject({
        type: 'boolean',
        nullable: false,
        defaultValue: 'false',
      });
      expect(await db.schema.hasColumn(DEFAULT_TABLES.transactions, 'token')).toBe(false);
    },
    POSTGRES_TIMEOUT,
  );

  it(
    'leaves the shared transaction usable when a migration re-adds an existing constraint',
    async () => {
      const ran = await runMigrations(db, DEFAULT_TABLES);

      expect(ran).toContain('0005_add_rate_limit_unique_index');

      const recorded = await db(MIGRATIONS_TABLE).select('name');

      expect(recorded).toHaveLength(ran.length);
    },
    POSTGRES_TIMEOUT,
  );

  it(
    'is a no-op on a second run',
    async () => {
      await runMigrations(db, DEFAULT_TABLES);

      expect(await runMigrations(db, DEFAULT_TABLES)).toEqual([]);
    },
    POSTGRES_TIMEOUT,
  );
});
