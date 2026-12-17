import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { cancellingToken, signedCancellationBody } from '../helpers/token-cancellation-callback';
import { createTokenSisp, tokenCallbackRequest } from '../helpers/token-enrollment-callback';

const dir = mkdtempSync(join(tmpdir(), 'sisp-rotate-key-cancelled-'));
const OLD_KEY = 'cancelled-token-old-key';
const NEW_KEY = 'cancelled-token-new-key';

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function withSisp<T>(
  filename: string,
  keys: { appKey: string; previousAppKeys?: string[] },
  work: (sisp: Sisp) => Promise<T>,
): Promise<T> {
  const sisp = await createTokenSisp({
    ...keys,
    database: { client: 'better-sqlite3', connection: { filename }, autoMigrate: true },
  });

  try {
    return await work(sisp);
  } finally {
    await sisp.destroy();
  }
}

describe('rotating the key over cancelled tokens', () => {
  it('skips the forgotten token and keeps the row cancelled', async () => {
    const filename = join(dir, 'cancelled.db');
    const id = await withSisp(filename, { appKey: OLD_KEY }, async (sisp) => {
      const cancellation = await cancellingToken(sisp);

      await sisp.handlers.handleTokenCallback(
        tokenCallbackRequest(signedCancellationBody(cancellation)),
      );

      return cancellation.id;
    });

    const result = await withSisp(
      filename,
      { appKey: NEW_KEY, previousAppKeys: [OLD_KEY] },
      async (sisp) => {
        const rotation = await sisp.rotateEncryptionKey({ batch: 10 });

        expect(await sisp.storage.tokens.findById(id)).toMatchObject({
          status: TokenStatus.Cancelled,
          token: null,
          token_hash: null,
        });

        return rotation;
      },
    );

    expect(result.unreadableValues).toEqual([]);
  });
});
