import type { Knex } from 'knex';
import type { SispTables } from '../../../../application/config';

const POSTGRES_LOCK_TIMEOUT = '5s';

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

  await withPostgresLockTimeout(db, async () => {
    await db.schema.alterTable(tables.transactions, (table) => {
      if (!hasEntityCode) {
        table.string('entity_code', 5).nullable();
      }

      if (!hasReferenceNumber) {
        table.string('reference_number', 9).nullable();
      }
    });
  });
}

async function withPostgresLockTimeout(db: Knex, alter: () => Promise<void>): Promise<void> {
  if (db.client.dialect !== 'postgresql') {
    return alter();
  }

  const previous = await db.raw("select current_setting('lock_timeout') as value");

  await db.raw("select set_config('lock_timeout', ?, true)", [POSTGRES_LOCK_TIMEOUT]);
  await alter();
  await db.raw("select set_config('lock_timeout', ?, true)", [previous.rows[0].value]);
}
