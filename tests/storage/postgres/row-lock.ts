import type { Pool, PoolClient } from 'pg';
import type { RowLockOutcome } from '../contract/types';

const BLOCKED_FOR_MS = 400;

async function lockRow(pool: Pool, table: string, id: number): Promise<PoolClient> {
  const holder = await pool.connect();

  try {
    await holder.query('begin');
    await holder.query(`select id from "${table}" where id = $1 for update`, [id]);

    return holder;
  } catch (error) {
    holder.release();

    throw error;
  }
}

export async function whileRowLocked<T>(
  pool: Pool,
  table: string,
  id: number,
  attempt: () => Promise<T>,
): Promise<RowLockOutcome<T>> {
  const holder = await lockRow(pool, table, id);
  let settled = false;
  const running = attempt().finally(() => {
    settled = true;
  });
  running.catch(() => undefined);

  await new Promise((wait) => setTimeout(wait, BLOCKED_FOR_MS));

  const settledWhileLocked = settled;

  try {
    await holder.query('rollback');
  } finally {
    holder.release();
  }

  return { settledWhileLocked, result: await running };
}
