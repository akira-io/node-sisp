import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../src/application/config';
import { createSisp } from '../../src/application/create-sisp';
import { ENCRYPTED_COLUMNS } from '../../src/core/contracts/maintenance';
import { PayloadCipher } from '../../src/infrastructure/storage/knex/encryption';
import { makeMaintenanceRepository } from '../../src/infrastructure/storage/prisma/repositories/maintenance';

const dir = mkdtempSync(join(tmpdir(), 'sisp-rotate-key-no-tokens-'));

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function tokenColumns() {
  return ENCRYPTED_COLUMNS.find((entry) => entry.table === 'tokens')?.columns ?? [];
}

describe('rotating the key on an installation without sisp_tokens', () => {
  it('skips the missing table on knex and rotates the others', async () => {
    const filename = join(dir, 'no-tokens.db');
    const base = { posId: '90051', posAutCode: 'code', allowWeakAppKey: true };
    const database = { client: 'better-sqlite3' as const, connection: { filename } };
    const before = await createSisp({
      ...base,
      appKey: 'old-key',
      database: { ...database, autoMigrate: true },
    });

    try {
      await before.models.transactions.create({
        merchantRef: 'REF-NO-TOKENS',
        merchantSession: 'SES-NO-TOKENS',
        amount: 1000,
        payload: { posID: '90051' },
      });
    } finally {
      await before.destroy();
    }

    const raw = new Database(filename);
    raw.exec(`drop table ${DEFAULT_TABLES.tokens}`);
    raw.close();

    const rotating = await createSisp({
      ...base,
      appKey: 'new-key',
      previousAppKeys: ['old-key'],
      database: { ...database, autoMigrate: false },
    });

    try {
      const result = await rotating.rotateEncryptionKey({ batch: 10 });

      expect(result).toMatchObject({ rewritten: 1, unreadable: 0, stoppedEarly: false });
    } finally {
      await rotating.destroy();
    }
  });

  it('skips the table on Prisma when the client has no sispToken delegate', async () => {
    const clientWithoutTokens = {
      $queryRawUnsafe: () => {
        throw new Error('the tokens table must not be queried');
      },
    };
    const maintenance = makeMaintenanceRepository(
      clientWithoutTokens as never,
      DEFAULT_TABLES,
      new PayloadCipher({ current: 'new-key', previous: ['old-key'] }),
      'sqlite',
    );

    expect(
      await maintenance.reencryptBatch({
        table: 'tokens',
        columns: tokenColumns(),
        afterId: 0,
        limit: 10,
      }),
    ).toMatchObject({ processed: 0, lastId: null, unreadableValues: [] });
  });
});
