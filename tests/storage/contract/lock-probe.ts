import type { SispStorage, SispStorageTx } from '../../../src/core/contracts/storage';

const WAITER_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 20;

export interface RowLockOutcome<T> {
  waitedOnLock: boolean;
  result: T;
}

export interface LockProbe {
  holdRow(table: string, id: number): Promise<() => Promise<void>>;
  hasWaiterOn(table: string): Promise<boolean>;
}

async function observedWaiting(
  probe: LockProbe,
  table: string,
  settled: () => boolean,
): Promise<boolean> {
  const deadline = Date.now() + WAITER_TIMEOUT_MS;

  while (Date.now() < deadline && !settled()) {
    if (await probe.hasWaiterOn(table)) {
      return !settled();
    }

    await new Promise((wait) => setTimeout(wait, POLL_INTERVAL_MS));
  }

  return false;
}

async function observeWhileHeld<T>(
  probe: LockProbe,
  table: string,
  release: () => Promise<void>,
  attempt: () => Promise<T>,
): Promise<RowLockOutcome<T>> {
  let settled = false;
  const running = Promise.resolve()
    .then(attempt)
    .finally(() => {
      settled = true;
    });
  running.catch(() => undefined);
  let waitedOnLock: boolean;

  try {
    waitedOnLock = await observedWaiting(probe, table, () => settled);
  } finally {
    await release();
  }

  return { waitedOnLock, result: await running };
}

export async function whileRowLocked<T>(
  probe: LockProbe,
  table: string,
  id: number,
  attempt: () => Promise<T>,
): Promise<RowLockOutcome<T>> {
  const release = await probe.holdRow(table, id);

  return observeWhileHeld(probe, table, release, attempt);
}

export async function whileUnitHolds<T>(
  storage: SispStorage,
  probe: LockProbe,
  table: string,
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

  return observeWhileHeld(
    probe,
    table,
    async () => {
      release();
      await holding;
    },
    attempt,
  );
}
