import type { Knex } from 'knex';

export async function knexTableExists(db: Knex, table: string): Promise<boolean> {
  if (db.client.dialect !== 'postgresql') {
    return db.schema.hasTable(table);
  }

  const { rows } = await db.raw<{ rows: unknown[] }>(
    "select 1 as found from pg_class where oid = to_regclass(quote_ident(?)) and relkind in ('r', 'p')",
    [table],
  );

  return rows.length > 0;
}
