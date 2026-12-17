import type { Pool, PoolClient } from 'pg';
import type { LockProbe } from '../contract/lock-probe';

const quotedTable = (table: string) => `"${table}"`;

async function unlockRow(holder: PoolClient): Promise<void> {
  try {
    await holder.query('rollback');
  } catch (error) {
    holder.release(true);

    throw error;
  }

  holder.release();
}

async function lockRow(pool: Pool, table: string, id: number): Promise<() => Promise<void>> {
  const holder = await pool.connect();

  try {
    await holder.query('begin');
    await holder.query(`select id from ${quotedTable(table)} where id = $1 for update`, [id]);

    return () => unlockRow(holder);
  } catch (error) {
    holder.release(true);

    throw error;
  }
}

async function hasWaiterOn(pool: Pool, table: string): Promise<boolean> {
  const { rows } = await pool.query<{ waiting: boolean }>(
    `select exists (
       select 1 from pg_locks
        where relation = to_regclass($1)
          and cardinality(pg_blocking_pids(pid)) > 0
     ) as waiting`,
    [quotedTable(table)],
  );

  return rows[0]?.waiting === true;
}

export function postgresLockProbe(pool: Pool): LockProbe {
  return {
    holdRow: (table, id) => lockRow(pool, table, id),
    hasWaiterOn: (table) => hasWaiterOn(pool, table),
  };
}
