import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../src/application/config';
import { createSisp } from '../../src/application/create-sisp';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { tokenVaultFor } from '../helpers/token-vault';

const dir = mkdtempSync(join(tmpdir(), 'sisp-rotate-key-tokens-'));
const TOKEN = '987654321';

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function storedToken(filename: string, id: number): { token: string; token_hash: string } {
  const probe = new Database(filename, { readonly: true });

  try {
    return probe
      .prepare(`select token, token_hash from ${DEFAULT_TABLES.tokens} where id = ?`)
      .get(id) as { token: string; token_hash: string };
  } finally {
    probe.close();
  }
}

describe('Sisp.rotateEncryptionKey over stored tokens', () => {
  it('re-seals the token column and keeps the token findable by its lookup hash', async () => {
    const filename = join(dir, 'tokens.db');
    const database = {
      client: 'better-sqlite3' as const,
      connection: { filename },
      autoMigrate: true,
    };
    const base = { posId: '90051', posAutCode: 'code', database, allowWeakAppKey: true };
    const before = await createSisp({ ...base, appKey: 'old-key' });
    let id = 0;

    try {
      const sealed = tokenVaultFor({ current: 'old-key' }).seal(TOKEN);
      const created = await before.storage.tokens.create({
        pos_id: '90051',
        owner_reference: 'customer-1',
        minimum_amount_cents: 10_000,
        status: TokenStatus.Active,
        enrollment_merchant_ref: 'R-ROTATE-TOKEN',
        enrollment_merchant_session: 'S-ROTATE-TOKEN',
        token: sealed.ciphertext,
        token_hash: sealed.hash,
      });

      id = created.id;
    } finally {
      await before.destroy();
    }

    const original = storedToken(filename, id);
    const rotating = await createSisp({ ...base, appKey: 'new-key', previousAppKeys: ['old-key'] });

    try {
      const result = await rotating.rotateEncryptionKey({ batch: 10 });

      expect(result.rewritten).toBe(1);
      expect(result.unreadableValues).toEqual([]);

      const vault = tokenVaultFor({ current: 'new-key', previous: ['old-key'] });
      const found = await rotating.storage.tokens.findActiveByHash(
        '90051',
        vault.lookupHashes(TOKEN),
      );

      expect(found?.id).toBe(id);
    } finally {
      await rotating.destroy();
    }

    const rotated = storedToken(filename, id);

    expect(rotated.token).toMatch(/^sisp\.v2:/);
    expect(rotated.token).not.toBe(original.token);
    expect(rotated.token).not.toContain(TOKEN);
    expect(rotated.token_hash).not.toBe(original.token_hash);
    expect(rotated.token_hash).toBe(tokenVaultFor({ current: 'new-key' }).hash(TOKEN));
    expect(tokenVaultFor({ current: 'new-key' }).open(rotated.token)).toBe(TOKEN);
  });
});
