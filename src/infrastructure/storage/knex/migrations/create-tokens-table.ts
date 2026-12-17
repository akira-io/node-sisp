import type { Knex } from 'knex';
import type { SispTables } from '../../../../application/config';
import { indexName, MYSQL_IDENTIFIER_LIMIT, uniqueName } from '../../index-naming';

const UNIQUES = [
  ['pos_id', 'token_hash'],
  ['enrollment_merchant_ref', 'enrollment_merchant_session'],
  ['cancellation_merchant_ref', 'cancellation_merchant_session'],
];

export async function createTokensTable(db: Knex, tables: SispTables): Promise<void> {
  if (await db.schema.hasTable(tables.tokens)) {
    return;
  }

  const mysql = ['mysql', 'mysql2'].includes(String(db.client.config.client));

  await db.schema.createTable(tables.tokens, (table) =>
    defineTokensTable(table, tables.tokens, mysql),
  );
}

export function defineTokensTable(
  table: Knex.CreateTableBuilder,
  tableName: string,
  mysql: boolean,
): void {
  const limit = mysql ? MYSQL_IDENTIFIER_LIMIT : undefined;

  table.bigIncrements('id');
  table.string('pos_id', 8).notNullable();
  table.string('owner_reference').notNullable();
  table.text('token').nullable();
  table.string('token_hash', 64).nullable();
  table.string('description', 100).nullable();
  table.string('pan_last4', 4).nullable();
  table.bigInteger('minimum_amount_cents').notNullable();
  table.integer('max_transactions').nullable();
  table.bigInteger('max_amount_cents').nullable();
  table.string('limit_date', 10).nullable();
  table.string('status').notNullable().defaultTo('pending');
  table.string('enrollment_merchant_ref', 15).notNullable();
  table.string('enrollment_merchant_session', 15).notNullable();
  table.string('cancellation_merchant_ref', 15).nullable();
  table.string('cancellation_merchant_session', 15).nullable();
  table.string('enrollment_message_id', 20).nullable();
  table.string('cancellation_message_id', 20).nullable();
  table.dateTime('activated_at').nullable();
  table.dateTime('cancelled_at').nullable();
  table.timestamps();

  for (const columns of UNIQUES) {
    table.unique(columns, { indexName: mysql ? uniqueName(tableName, columns, limit) : undefined });
  }

  table.index(['owner_reference'], indexName(tableName, ['owner_reference'], limit));
}
