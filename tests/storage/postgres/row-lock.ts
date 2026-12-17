import type { Pool, PoolClient } from 'pg';
import { type RowLockOutcome, settleWhileHeld } from '../contract/lock-window';

async function lockRow(pool: Pool, table: string, id: number): Promise<PoolClient> {
  const holder = await pool.connect();

  try {
    await holder.query('begin');
    await holder.query(`select id from "${table}" where id = $1 for update`, [id]);

    return holder;
  } catch (error) {
    holder.release(true);

    throw error;
  }
}

async function unlockRow(holder: PoolClient): Promise<void> {
  try {
    await holder.query('rollback');
  } catch (error) {
    holder.release(true);

    throw error;
  }

  holder.release();
}

export async function whileRowLocked<T>(
  pool: Pool,
  table: string,
  id: number,
  attempt: () => Promise<T>,
): Promise<RowLockOutcome<T>> {
  const holder = await lockRow(pool, table, id);

  return settleWhileHeld(attempt, () => unlockRow(holder));
}
