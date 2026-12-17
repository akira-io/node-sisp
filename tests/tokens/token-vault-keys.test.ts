import { afterEach, describe, expect, it } from 'vitest';
import { TokenEncryptionKeyMissingError } from '../../src';
import { DEFAULT_TABLES } from '../../src/application/config';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import type { PayloadCipherKeys } from '../../src/core/contracts/storage';
import { KnexStorage } from '../../src/infrastructure/storage/knex/knex-storage';

let sisp: Sisp | undefined;

async function sispOnStorageWith(keys: PayloadCipherKeys, appKey?: string): Promise<Sisp> {
  const storage = await KnexStorage.create(
    { client: 'better-sqlite3', connection: { filename: ':memory:' }, autoMigrate: true },
    DEFAULT_TABLES,
    keys,
  );
  await storage.migrate?.();

  sisp = await createSisp({ posId: '90051', posAutCode: 'X', sandbox: true, appKey, storage });

  return sisp;
}

afterEach(async () => {
  await sisp?.destroy();
  sisp = undefined;
});

describe('the token vault keys of a caller-provided storage', () => {
  it('come from the storage, not from the appKey in the configuration', async () => {
    const instance = await sispOnStorageWith({ current: 'storage-key', previous: ['old-key'] });

    await instance.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: 1 });

    expect(await instance.tokens.listByOwner('customer-42')).toHaveLength(1);
  });

  it('refuse tokens when the storage has no key even if the configuration has one', async () => {
    const instance = await sispOnStorageWith({ current: null }, 'config-only-app-key');

    await expect(
      instance.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: 1 }),
    ).rejects.toThrow(TokenEncryptionKeyMissingError);
    expect(await instance.storage.tokens.listByOwner('90051', 'customer-42')).toEqual([]);
  });
});
