import knexFactory, { type Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../src/application/config';
import { indexName, MYSQL_IDENTIFIER_LIMIT } from '../../src/infrastructure/storage/index-naming';
import { runMigrations } from '../../src/infrastructure/storage/knex/auto-migrate';
import { createKnexInstance } from '../../src/infrastructure/storage/knex/create-knex';
import {
  addTransactionTokenId,
  defineTransactionTokenId,
} from '../../src/infrastructure/storage/knex/migrations/add-transaction-token-id';

const LONG_TABLE = `tenant_${'x'.repeat(50)}_sisp_transactions`;

function ddl(client: string, tableName: string): string {
  const db = knexFactory({ client });

  return db.schema
    .alterTable(tableName, (table) =>
      defineTransactionTokenId(table, tableName, client === 'mysql2'),
    )
    .toString();
}

async function indexedColumns(db: Knex, table: string): Promise<string[][]> {
  const indexes = (await db.raw(`pragma index_list(${table})`)) as { name: string }[];

  return Promise.all(
    indexes.map(async (index) =>
      ((await db.raw(`pragma index_info(${index.name})`)) as { name: string }[]).map(
        (column) => column.name,
      ),
    ),
  );
}

describe('the token_id DDL', () => {
  it('adds a nullable bigint with no foreign key', () => {
    const sql = ddl('pg', 'sisp_transactions');

    expect(sql).toContain('add column "token_id" bigint null');
    expect(sql).not.toContain('foreign key');
    expect(sql).not.toContain('references');
  });

  it('names the token_id index explicitly', () => {
    expect(ddl('pg', 'sisp_transactions')).toContain(
      'create index "sisp_transactions_token_id_index" on "sisp_transactions" ("token_id")',
    );
  });

  it('names the token_id index within the MySQL identifier limit', () => {
    const name = indexName(LONG_TABLE, ['token_id'], MYSQL_IDENTIFIER_LIMIT);

    expect(name.length).toBeLessThanOrEqual(MYSQL_IDENTIFIER_LIMIT);
    expect(ddl('mysql2', LONG_TABLE)).toContain(`add index \`${name}\`(\`token_id\`)`);
  });
});

describe('0012_add_transaction_token_id', () => {
  let db: Knex;

  beforeEach(async () => {
    db = await createKnexInstance({
      client: 'better-sqlite3',
      connection: { filename: ':memory:' },
    });
    await runMigrations(db, DEFAULT_TABLES);
  });

  afterEach(async () => {
    await db.destroy();
  });

  it('indexes transactions on token_id', async () => {
    expect(await indexedColumns(db, DEFAULT_TABLES.transactions)).toContainEqual(['token_id']);
  });

  it('leaves token_id empty on the rows written before it', async () => {
    await db.schema.alterTable(DEFAULT_TABLES.transactions, (table) => {
      table.dropIndex(['token_id'], indexName(DEFAULT_TABLES.transactions, ['token_id']));
    });
    await db.schema.alterTable(DEFAULT_TABLES.transactions, (table) => {
      table.dropColumn('token_id');
    });
    await db(DEFAULT_TABLES.transactions).insert({
      merchant_ref: 'REF-BEFORE-0012',
      merchant_session: 'SES-BEFORE-0012',
      amount_cents: 1000,
    });

    await addTransactionTokenId(db, DEFAULT_TABLES);
    await addTransactionTokenId(db, DEFAULT_TABLES);

    expect(await db(DEFAULT_TABLES.transactions).first('token_id')).toEqual({ token_id: null });
    expect(await indexedColumns(db, DEFAULT_TABLES.transactions)).toContainEqual(['token_id']);
  });

  it('does nothing when the transactions table does not exist', async () => {
    await expect(
      addTransactionTokenId(db, { ...DEFAULT_TABLES, transactions: 'missing_transactions' }),
    ).resolves.toBeUndefined();
    expect(await db.schema.hasTable('missing_transactions')).toBe(false);
  });
});
