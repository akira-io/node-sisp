import { type SQL, sql } from 'drizzle-orm';
import type { DrizzleConnection } from './client';
import { serialize } from './client';
import type { DrizzleDialect } from './migrations';

interface CatalogRunner {
  all?(query: SQL): PromiseLike<unknown>;
  execute?(query: SQL): PromiseLike<unknown>;
}

export async function drizzleTableExists(
  connection: DrizzleConnection,
  table: string,
): Promise<boolean> {
  const rows = await serialize(connection, () =>
    catalogRows(connection.db as CatalogRunner, catalogQuery(connection.dialect, table)),
  );

  return rows.length > 0;
}

function catalogQuery(dialect: DrizzleDialect, table: string): SQL {
  const queries: Record<DrizzleDialect, SQL> = {
    sqlite: sql`select name from sqlite_master where type = 'table' and name = ${table}`,
    postgresql: sql`select 1 as found from pg_class where oid = to_regclass(quote_ident(${table})) and relkind in ('r', 'p')`,
    mysql: sql`select table_name from information_schema.tables where table_schema = database() and table_name = ${table}`,
  };

  return queries[dialect];
}

async function catalogRows(db: CatalogRunner, query: SQL): Promise<unknown[]> {
  if (typeof db.all === 'function') {
    return rowsOf(await db.all(query));
  }

  if (typeof db.execute === 'function') {
    return rowsOf(await db.execute(query));
  }

  throw new Error('The Drizzle database exposes neither all() nor execute().');
}

function rowsOf(result: unknown): unknown[] {
  if (Array.isArray(result)) {
    return Array.isArray(result[0]) ? result[0] : result;
  }

  const { rows } = (result ?? {}) as { rows?: unknown[] };

  return rows ?? [];
}
