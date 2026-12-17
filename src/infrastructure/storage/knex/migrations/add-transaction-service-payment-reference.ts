import type { Knex } from 'knex';
import type { SispTables } from '../../../../application/config';

export async function addTransactionServicePaymentReference(
  db: Knex,
  tables: SispTables,
): Promise<void> {
  if (!(await db.schema.hasTable(tables.transactions))) {
    return;
  }

  const hasEntityCode = await db.schema.hasColumn(tables.transactions, 'entity_code');
  const hasReferenceNumber = await db.schema.hasColumn(tables.transactions, 'reference_number');

  if (hasEntityCode && hasReferenceNumber) {
    return;
  }

  await db.schema.alterTable(tables.transactions, (table) => {
    if (!hasEntityCode) {
      table.string('entity_code', 5).nullable();
    }

    if (!hasReferenceNumber) {
      table.string('reference_number', 9).nullable();
    }
  });
}
