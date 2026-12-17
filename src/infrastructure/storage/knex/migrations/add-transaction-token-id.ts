import type { Knex } from 'knex';
import type { SispTables } from '../../../../application/config';
import { indexName, MYSQL_IDENTIFIER_LIMIT } from '../../index-naming';

export async function addTransactionTokenId(db: Knex, tables: SispTables): Promise<void> {
  if (!(await db.schema.hasTable(tables.transactions))) {
    return;
  }

  if (await db.schema.hasColumn(tables.transactions, 'token_id')) {
    return;
  }

  const mysql = ['mysql', 'mysql2'].includes(String(db.client.config.client));

  await db.schema.alterTable(tables.transactions, (table) =>
    defineTransactionTokenId(table, tables.transactions, mysql),
  );
}

export function defineTransactionTokenId(
  table: Knex.AlterTableBuilder,
  tableName: string,
  mysql: boolean,
): void {
  const limit = mysql ? MYSQL_IDENTIFIER_LIMIT : undefined;

  table.bigInteger('token_id').nullable();
  table.index(['token_id'], indexName(tableName, ['token_id'], limit));
}
