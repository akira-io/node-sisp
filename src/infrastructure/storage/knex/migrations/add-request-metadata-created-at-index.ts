import type { Knex } from 'knex';
import type { SispTables } from '../../../../application/config';
import { isIndexAlreadyExistsError } from '../../../../support/database-errors';

const POSTGRES_IDENTIFIER_BYTES = 63;

const TABLE_INDEXES_SQL = `
  select index_class.relname as name,
         pg_index.indisvalid as valid,
         pg_index.indisunique as unique,
         coalesce(pg_am.amname = 'btree'
           and pg_index.indpred is null
           and pg_index.indnkeyatts = 1
           and pg_attribute.attname = 'created_at', false) as on_created_at
    from pg_index
    join pg_class table_class on table_class.oid = pg_index.indrelid
    join pg_class index_class on index_class.oid = pg_index.indexrelid
    join pg_am on pg_am.oid = index_class.relam
    join pg_namespace on pg_namespace.oid = table_class.relnamespace
    left join pg_attribute on pg_attribute.attrelid = table_class.oid
                          and pg_attribute.attnum = pg_index.indkey[0]
   where pg_namespace.nspname = current_schema()
     and table_class.relname = ?`;

interface TableIndex {
  name: string;
  valid: boolean;
  unique: boolean;
  on_created_at: boolean;
}

export async function addRequestMetadataCreatedAtIndex(
  db: Knex,
  tables: SispTables,
): Promise<void> {
  if (!(await db.schema.hasTable(tables.requestMetadata))) {
    return;
  }

  if (db.client.dialect === 'postgresql') {
    await addPostgresCreatedAtIndex(db, tables.requestMetadata);

    return;
  }

  try {
    await createCreatedAtIndex(db, tables.requestMetadata);
  } catch (error) {
    if (!isIndexAlreadyExistsError(error)) {
      throw error;
    }
  }
}

async function addPostgresCreatedAtIndex(db: Knex, table: string): Promise<void> {
  const result = await db.raw(TABLE_INDEXES_SQL, [table]);
  const indexes: TableIndex[] = result.rows;
  const candidates = indexes.filter((index) => index.on_created_at);

  if (candidates.some((index) => index.valid && !index.unique)) {
    return;
  }

  const invalid = candidates.find((index) => !index.valid);

  if (invalid !== undefined) {
    throw new Error(
      `Index "${invalid.name}" on ${table}(created_at) is not valid yet: a CREATE INDEX ` +
        'CONCURRENTLY is still running in another session, or it failed. Wait for a running ' +
        `build to finish; otherwise run DROP INDEX CONCURRENTLY "${invalid.name}" and build it ` +
        'again or let this migration create it.',
    );
  }

  const defaultName = postgresDefaultIndexName(table);

  if (indexes.some((index) => index.name === defaultName)) {
    throw new Error(
      `Index "${defaultName}" already exists on ${table} but is not a plain index on ` +
        'created_at. Rename or drop it, then run the migration again.',
    );
  }

  await createCreatedAtIndex(db, table);
}

function postgresDefaultIndexName(table: string): string {
  const knexName = `${table.replace(/\.|-/g, '_')}_created_at_index`.toLowerCase();

  return Buffer.from(knexName).subarray(0, POSTGRES_IDENTIFIER_BYTES).toString();
}

async function createCreatedAtIndex(db: Knex, table: string): Promise<void> {
  await db.schema.alterTable(table, (builder) => {
    builder.index(['created_at']);
  });
}
