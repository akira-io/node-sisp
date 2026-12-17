import type { Knex } from 'knex';
import type { SispTables } from '../../../../application/config';
import { MYSQL_IDENTIFIER_LIMIT, uniqueName } from '../../drizzle/schema/naming';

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

  await db.schema.createTable(tables.tokens, (table) => {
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
    table.date('limit_date').nullable();
    table.string('status').notNullable().defaultTo('pending');
    table.string('enrollment_merchant_ref', 15).notNullable();
    table.string('enrollment_merchant_session', 15).notNullable();
    table.string('cancellation_merchant_ref', 15).nullable();
    table.string('cancellation_merchant_session', 15).nullable();
    table.string('enrollment_message_id', 20).nullable();
    table.string('cancellation_message_id', 20).nullable();
    table.timestamp('activated_at').nullable();
    table.timestamp('cancelled_at').nullable();
    table.timestamps();
    for (const columns of UNIQUES) {
      table.unique(columns, {
        indexName: mysql ? uniqueName(tables.tokens, columns, MYSQL_IDENTIFIER_LIMIT) : undefined,
      });
    }

    table.index(['owner_reference']);
  });
}
