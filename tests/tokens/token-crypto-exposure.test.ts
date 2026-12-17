import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../src/application/config';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { KnexStorage } from '../../src/infrastructure/storage/knex/knex-storage';
import { findInObjectGraph } from '../helpers/find-in-object-graph';

const APP_KEY = 'exposure-current-master-key';
const PREVIOUS_KEY = 'exposure-previous-master-key';
const INSPECTION_DEPTH = 8;

let sisp: Sisp | undefined;

afterEach(async () => {
  await sisp?.destroy();
  sisp = undefined;
});

async function sispOnStorage(): Promise<Sisp> {
  const storage = await KnexStorage.create(
    { client: 'better-sqlite3', connection: { filename: ':memory:' }, autoMigrate: true },
    DEFAULT_TABLES,
    { current: APP_KEY, previous: [PREVIOUS_KEY] },
  );
  await storage.migrate?.();

  sisp = await createSisp({ posId: '90051', posAutCode: 'X', sandbox: true, storage });

  return sisp;
}

function reachableSerializations(root: unknown): string[] {
  const seen = new Set<unknown>();
  const pending: unknown[] = [root];
  const serialized: string[] = [];

  while (pending.length > 0) {
    const value = pending.pop();

    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
      continue;
    }

    if (seen.has(value)) {
      continue;
    }

    seen.add(value);
    serialized.push(safeStringify(value));

    for (const key of Reflect.ownKeys(value as object)) {
      const descriptor = Reflect.getOwnPropertyDescriptor(value as object, key);

      if (descriptor !== undefined && 'value' in descriptor) {
        pending.push(descriptor.value);
      }
    }
  }

  return serialized;
}

function safeStringify(value: unknown): string {
  const ancestors = new WeakSet<object>();

  try {
    return (
      JSON.stringify(value, (_key, nested: unknown) => {
        if (typeof nested === 'bigint') {
          return nested.toString();
        }

        if (nested !== null && typeof nested === 'object') {
          if (ancestors.has(nested)) {
            return '[circular]';
          }

          ancestors.add(nested);
        }

        return nested;
      }) ?? ''
    );
  } catch {
    return '';
  }
}

describe('the master keys of a caller-provided storage', () => {
  it('stay out of the object graph of the storage and of the Sisp instance', async () => {
    const instance = await sispOnStorage();

    const masterKeys = [APP_KEY, PREVIOUS_KEY];

    expect(findInObjectGraph(instance.storage, masterKeys, INSPECTION_DEPTH)).toBeNull();
    expect(findInObjectGraph(instance, masterKeys, INSPECTION_DEPTH)).toBeNull();
  });

  it('stay out of the JSON of everything reachable from sisp.storage', async () => {
    const instance = await sispOnStorage();
    const serialized = reachableSerializations(instance.storage).join('\n');

    expect(serialized).not.toContain(APP_KEY);
    expect(serialized).not.toContain(PREVIOUS_KEY);
  });

  it('still lets the storage seal and open a token', async () => {
    const instance = await sispOnStorage();
    const crypto = instance.storage.tokenCrypto();

    expect(crypto.open(crypto.seal('123456789'))).toBe('123456789');
  });
});
