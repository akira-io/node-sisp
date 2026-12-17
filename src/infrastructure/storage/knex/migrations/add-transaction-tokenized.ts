import type { Knex } from 'knex';
import type { SispTables } from '../../../../application/config';

export async function addTransactionTokenized(db: Knex, tables: SispTables): Promise<void> {
  if (!(await db.schema.hasTable(tables.transactions))) {
    return;
  }

  if (await db.schema.hasColumn(tables.transactions, 'tokenized')) {
    return;
  }

  await db.schema.alterTable(tables.transactions, (table) => {
    table.boolean('tokenized').notNullable().defaultTo(false);
  });
}
