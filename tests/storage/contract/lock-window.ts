import type { SispStorage, SispStorageTx } from '../../../src/core/contracts/storage';

const BLOCKED_FOR_MS = 400;

export interface RowLockOutcome<T> {
  settledWhileLocked: boolean;
  result: T;
}

export async function settleWhileHeld<T>(
  attempt: () => Promise<T>,
  release: () => Promise<void>,
): Promise<RowLockOutcome<T>> {
  let settled = false;
  const running = attempt().finally(() => {
    settled = true;
  });
  running.catch(() => undefined);

  await new Promise((wait) => setTimeout(wait, BLOCKED_FOR_MS));

  const settledWhileLocked = settled;

  await release();

  return { settledWhileLocked, result: await running };
}

export async function whileUnitHolds<T>(
  storage: SispStorage,
  lock: (unit: SispStorageTx) => Promise<unknown>,
  attempt: () => Promise<T>,
): Promise<RowLockOutcome<T>> {
  let markLocked = () => {};
  let release = () => {};
  const locked = new Promise<void>((resolve) => {
    markLocked = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const holding = storage.transaction(async (unit) => {
    await lock(unit);
    markLocked();
    await released;
  });

  await Promise.race([locked, holding]);

  return settleWhileHeld(attempt, async () => {
    release();
    await holding;
  });
}
