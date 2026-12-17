import type { Knex } from 'knex';
import type { SispTables } from '../../../../application/config';
import { MYSQL_IDENTIFIER_LIMIT, uniqueName } from '../../index-naming';
import type { SqlDialect } from '../../sql-identifier';
import { tokenRequestPairsBackfillSql } from '../../token-request-pairs-backfill';

const PAIR = ['merchant_ref', 'merchant_session'];

export async function createTokenRequestPairsTable(db: Knex, tables: SispTables): Promise<void> {
  const dialect = dialectOf(db);

  if (!(await db.schema.hasTable(tables.tokenRequestPairs))) {
    await db.schema.createTable(tables.tokenRequestPairs, (table) =>
      defineTokenRequestPairsTable(table, tables.tokenRequestPairs, dialect === 'mysql'),
    );
  }

  if (await db.schema.hasTable(tables.tokens)) {
    await db.raw(tokenRequestPairsBackfillSql(tables, dialect));
  }
}

export function defineTokenRequestPairsTable(
  table: Knex.CreateTableBuilder,
  tableName: string,
  mysql: boolean,
): void {
  table.bigIncrements('id');
  table.string('merchant_ref', 15).notNullable();
  table.string('merchant_session', 15).notNullable();
  table.bigInteger('token_id').notNullable();
  table.dateTime('created_at').nullable();
  table.unique(PAIR, {
    indexName: mysql ? uniqueName(tableName, PAIR, MYSQL_IDENTIFIER_LIMIT) : undefined,
  });
}

function dialectOf(db: Knex): SqlDialect {
  const client = String(db.client.config.client);

  if (['mysql', 'mysql2'].includes(client)) {
    return 'mysql';
  }

  return client === 'pg' ? 'postgresql' : 'sqlite';
}
