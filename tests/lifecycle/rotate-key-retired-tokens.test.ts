import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import {
  createTokenSisp,
  ISSUED_TOKEN,
  pendingEnrollment,
  recordEvents,
  signedEnrollmentBody,
  TOKEN_POS_ID,
  tokenCallbackRequest,
} from '../helpers/token-enrollment-callback';
import { tokenVaultFor } from '../helpers/token-vault';

const dir = mkdtempSync(join(tmpdir(), 'sisp-rotate-key-retired-'));
const OLD_KEY = 'retired-token-old-key';
const NEW_KEY = 'retired-token-new-key';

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

async function enrollAndActivate(sisp: Sisp): Promise<number> {
  const enrollment = await pendingEnrollment(sisp);

  await sisp.handlers.handleTokenCallback(tokenCallbackRequest(signedEnrollmentBody(enrollment)));

  return enrollment.id;
}

describe('a token rotated to a new key after the old key is retired', () => {
  it('is still found and still blocks a second enrollment of the same token', async () => {
    const filename = join(dir, 'retired.db');
    const id = await withSisp(filename, { appKey: OLD_KEY }, enrollAndActivate);

    await withSisp(filename, { appKey: NEW_KEY, previousAppKeys: [OLD_KEY] }, (sisp) =>
      sisp.rotateEncryptionKey({ batch: 10 }),
    );

    await withSisp(filename, { appKey: NEW_KEY }, async (sisp) => {
      const found = await sisp.storage.tokens.findActiveByHash(
        TOKEN_POS_ID,
        tokenVaultFor({ current: NEW_KEY }).lookupHashes(ISSUED_TOKEN),
      );

      expect(found?.id).toBe(id);

      const events = recordEvents(sisp);
      const second = await enrollAndActivate(sisp);

      expect((await sisp.storage.tokens.findById(second))?.status).toBe(TokenStatus.Failed);
      expect((await sisp.storage.tokens.findById(id))?.status).toBe(TokenStatus.Active);
      expect(events).toMatchObject([
        {
          name: 'token:enrollment-failed',
          event: { reason: CallbackRejectionReasons.TokenAlreadyEnrolled },
        },
      ]);
    });
  });
});
