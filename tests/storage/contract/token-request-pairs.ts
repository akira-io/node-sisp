import { describe, expect, it } from 'vitest';
import { isUniqueConstraintError } from '../../../src/support/database-errors';
import { newToken } from './token-fixtures';
import type { GetContractSubject } from './types';

async function uniqueViolationOf(claim: Promise<void>): Promise<boolean> {
  try {
    await claim;
  } catch (error) {
    return isUniqueConstraintError(error);
  }

  return false;
}

export function runTokenRequestPairsContract(getSubject: GetContractSubject): void {
  describe('tokenRequestPairs.claim', () => {
    it('refuses a pair already claimed by any token with the driver unique violation', async () => {
      const { storage } = getSubject();
      const first = await storage.tokens.create(newToken('PAIR-1'));
      const second = await storage.tokens.create(newToken('PAIR-2'));
      const pair = { merchant_ref: 'RCLAIMED0000001', merchant_session: 'SCLAIMED0000001' };

      await storage.tokenRequestPairs.claim({ ...pair, token_id: first.id });

      expect(
        await uniqueViolationOf(storage.tokenRequestPairs.claim({ ...pair, token_id: second.id })),
      ).toBe(true);
      expect(
        await uniqueViolationOf(storage.tokenRequestPairs.claim({ ...pair, token_id: first.id })),
      ).toBe(true);
    });

    it('accepts a pair that shares only its reference or only its session', async () => {
      const { storage } = getSubject();
      const token = await storage.tokens.create(newToken('PAIR-HALF'));

      await storage.tokenRequestPairs.claim({
        merchant_ref: 'RHALF0000000001',
        merchant_session: 'SHALF0000000001',
        token_id: token.id,
      });

      await expect(
        storage.tokenRequestPairs.claim({
          merchant_ref: 'RHALF0000000001',
          merchant_session: 'SHALF0000000002',
          token_id: token.id,
        }),
      ).resolves.toBeUndefined();
      await expect(
        storage.tokenRequestPairs.claim({
          merchant_ref: 'RHALF0000000002',
          merchant_session: 'SHALF0000000001',
          token_id: token.id,
        }),
      ).resolves.toBeUndefined();
    });

    it('releases the pair and the token row when the transaction rolls back', async () => {
      const { storage } = getSubject();
      const pair = { merchant_ref: 'RROLLBACK000001', merchant_session: 'SROLLBACK000001' };
      const failure = new Error('rolled back');

      await expect(
        storage.transaction(async (tx) => {
          const token = await tx.tokens.create(newToken('PAIR-ROLLBACK'));

          await tx.tokenRequestPairs.claim({ ...pair, token_id: token.id });

          throw failure;
        }),
      ).rejects.toBe(failure);

      const token = await storage.tokens.create(newToken('PAIR-ROLLBACK'));

      await expect(
        storage.tokenRequestPairs.claim({ ...pair, token_id: token.id }),
      ).resolves.toBeUndefined();
    });

    it('rolls the token row back with a claim refused inside the transaction', async () => {
      const { storage } = getSubject();
      const owner = await storage.tokens.create(newToken('PAIR-OWNER'));
      const pair = { merchant_ref: 'RREFUSED000001X', merchant_session: 'SREFUSED000001X' };
      await storage.tokenRequestPairs.claim({ ...pair, token_id: owner.id });

      const refused = storage.transaction(async (tx) => {
        const token = await tx.tokens.create(newToken('PAIR-REFUSED'));

        await tx.tokenRequestPairs.claim({ ...pair, token_id: token.id });
      });

      expect(await uniqueViolationOf(refused)).toBe(true);
      expect(await storage.tokens.findByEnrollmentRequest('R-PAIR-REFUSED', 'S-PAIR-REFUSED')).toBe(
        null,
      );
    });
  });
}
