import knexFactory, { type Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../src/application/config';
import {
  MIGRATIONS_TABLE,
  runMigrations,
} from '../../src/infrastructure/storage/knex/auto-migrate';
import { addTransactionServicePaymentReference } from '../../src/infrastructure/storage/knex/migrations/add-transaction-service-payment-reference';
import { sleep } from '../../src/support/database-errors';

const connectionString = process.env.SISP_TEST_POSTGRES_URL;

const POSTGRES_TIMEOUT = 30_000;

const LOCK_WAIT_BUDGET_MS = 15_000;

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

  it.each(['pg', 'postgresql'])(
    'gives up on the service-payment reference columns while another session holds the table (client %s)',
    async (client) => {
      await db.destroy();
      db = knexFactory({ client, connection: connectionString });
      await runMigrations(db, DEFAULT_TABLES);
      await db.schema.alterTable(DEFAULT_TABLES.transactions, (table) => {
        table.dropColumn('entity_code');
        table.dropColumn('reference_number');
      });
      await db(MIGRATIONS_TABLE)
        .where('name', '0009_add_transaction_service_payment_reference')
        .delete();

      const reader = knexFactory({ client: 'pg', connection: connectionString });
      const readerTransaction = await reader.transaction();
      await readerTransaction.raw('lock table ?? in access share mode', [
        DEFAULT_TABLES.transactions,
      ]);

      const migration = runMigrations(db, DEFAULT_TABLES).then(
        () => 'migrated',
        (error: { code?: string }) => error.code,
      );

      try {
        const outcome = await Promise.race([
          migration,
          sleep(LOCK_WAIT_BUDGET_MS).then(() => 'still waiting for the lock'),
        ]);

        expect(outcome).toBe('55P03');
      } finally {
        await readerTransaction.rollback();
        await migration;
        await reader.destroy();
      }
    },
    POSTGRES_TIMEOUT,
  );

  it(
    'restores the session lock timeout after adding the service-payment reference columns',
    async () => {
      await runMigrations(db, DEFAULT_TABLES);
      await db.schema.alterTable(DEFAULT_TABLES.transactions, (table) => {
        table.dropColumn('entity_code');
        table.dropColumn('reference_number');
      });

      const lockTimeout = await db.transaction(async (trx) => {
        await trx.raw("set local lock_timeout = '42s'");
        await addTransactionServicePaymentReference(trx, DEFAULT_TABLES);

        return (await trx.raw("select current_setting('lock_timeout') as value")).rows[0].value;
      });

      expect(lockTimeout).toBe('42s');
      expect(await db.schema.hasColumn(DEFAULT_TABLES.transactions, 'entity_code')).toBe(true);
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
    'adds token_id as an indexed nullable bigint without a foreign key',
    async () => {
      const ran = await runMigrations(db, DEFAULT_TABLES);
      expect(ran).toContain('0012_add_transaction_token_id');
      expect(await db(DEFAULT_TABLES.transactions).columnInfo('token_id')).toMatchObject({
        type: 'bigint',
        nullable: true,
        defaultValue: null,
      });

      const indexes = await db.raw('select indexdef from pg_indexes where tablename = ?', [
        DEFAULT_TABLES.transactions,
      ]);
      const foreignKeys = await db.raw(
        `select conname from pg_constraint where conrelid = ?::regclass and contype = 'f'`,
        [DEFAULT_TABLES.transactions],
      );

      expect(indexes.rows.map((row: { indexdef: string }) => row.indexdef)).toContain(
        `CREATE INDEX ${DEFAULT_TABLES.transactions}_token_id_index ON public.${DEFAULT_TABLES.transactions} USING btree (token_id)`,
      );
      expect(foreignKeys.rows).toEqual([]);
    },
    POSTGRES_TIMEOUT,
  );

  it(
    'creates the tokens table with the sealed token and its lookup columns',
    async () => {
      const ran = await runMigrations(db, DEFAULT_TABLES);
      expect(ran).toContain('0011_create_tokens_table');

      const columns = await db(DEFAULT_TABLES.tokens).columnInfo();

      expect(columns.token).toMatchObject({ type: 'text', nullable: true });
      expect(columns.token_hash).toMatchObject({ maxLength: 64, nullable: true });
      expect(columns.pos_id).toMatchObject({ maxLength: 8, nullable: false });
      expect(columns.minimum_amount_cents).toMatchObject({ type: 'bigint', nullable: false });
      expect(columns.max_amount_cents).toMatchObject({ type: 'bigint', nullable: true });
      expect(columns.minimum_amount).toBeUndefined();
      expect(columns.limit_date).toMatchObject({
        type: 'character varying',
        maxLength: 10,
        nullable: true,
      });
      expect(columns.status).toMatchObject({
        nullable: false,
        defaultValue: "'pending'::character varying",
      });

      const uniques = await db.raw(
        `select indexdef from pg_indexes where tablename = ? and indexdef like 'CREATE UNIQUE%'`,
        [DEFAULT_TABLES.tokens],
      );
      const definitions = uniques.rows.map((row: { indexdef: string }) => row.indexdef).join('\n');

      expect(definitions).toContain('(pos_id, token_hash)');
      expect(definitions).toContain('(enrollment_merchant_ref, enrollment_merchant_session)');
      expect(definitions).toContain('(cancellation_merchant_ref, cancellation_merchant_session)');
    },
    POSTGRES_TIMEOUT,
  );

  it(
    'creates the token request pairs table with one unique pair and no foreign key',
    async () => {
      const ran = await runMigrations(db, DEFAULT_TABLES);
      expect(ran).toContain('0013_create_token_request_pairs_table');

      const table = DEFAULT_TABLES.tokenRequestPairs;
      const columns = await db(table).columnInfo();
      const uniques = await db.raw(
        `select indexdef from pg_indexes where schemaname = current_schema() and tablename = ? and indexdef like 'CREATE UNIQUE%'`,
        [table],
      );
      const foreignKeys = await db.raw(
        `select conname from pg_constraint where conrelid = ?::regclass and contype = 'f'`,
        [table],
      );

      expect(columns.merchant_ref).toMatchObject({ maxLength: 15, nullable: false });
      expect(columns.merchant_session).toMatchObject({ maxLength: 15, nullable: false });
      expect(columns.token_id).toMatchObject({ type: 'bigint', nullable: false });
      expect(columns.created_at).toMatchObject({ nullable: true });
      const definitions = uniques.rows.map((row: { indexdef: string }) => row.indexdef);

      expect(definitions).toHaveLength(2);
      expect(definitions).toEqual(
        expect.arrayContaining([
          expect.stringContaining('(id)'),
          expect.stringContaining('(merchant_ref, merchant_session)'),
        ]),
      );
      expect(foreignKeys.rows).toEqual([]);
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
