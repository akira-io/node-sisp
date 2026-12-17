import { describe, expect, it } from 'vitest';
import { TokenStatus } from '../../../src/domain/enums/token-status';
import { activated, CONTRACT_POS_ID } from './token-fixtures';
import type { GetContractSubject } from './types';

const CANCELLED_AT = '2026-12-17T11:00:05.000Z';
const LONG_AGO = '2020-01-01T00:00:00.000Z';

function cancelledChanges(tag: string) {
  return {
    status: TokenStatus.Cancelled,
    token: null,
    token_hash: null,
    cancellation_merchant_ref: `RC-${tag}`,
    cancellation_merchant_session: `SC-${tag}`,
    cancellation_message_id: `MSG-${tag}`,
    cancelled_at: CANCELLED_AT,
  };
}

export function runTokenCancellationContract(getSubject: GetContractSubject): void {
  describe('tokens.update for a cancellation', () => {
    it('stores the whole cancellation write and reads it back', async () => {
      const { storage } = getSubject();
      const token = await activated(storage, 'CANCELLED');

      const cancelled = await storage.tokens.update(token.id, cancelledChanges('CANCELLED'));

      expect(cancelled).toMatchObject({
        status: TokenStatus.Cancelled,
        token: null,
        token_hash: null,
        cancellation_message_id: 'MSG-CANCELLED',
        cancelled_at: CANCELLED_AT,
      });
      expect(await storage.tokens.findById(token.id)).toEqual(cancelled);
    });

    it('refreshes updated_at on every update', async () => {
      const { storage } = getSubject();
      const token = await activated(storage, 'REFRESHED');
      const before = Date.now();
      const aged = await storage.tokens.update(token.id, { updated_at: LONG_AGO });

      const cancelling = await storage.tokens.update(token.id, {
        status: TokenStatus.Cancelling,
        cancellation_merchant_ref: 'RC-REFRESHED',
        cancellation_merchant_session: 'SC-REFRESHED',
      });

      expect(aged.updated_at).toBe(LONG_AGO);
      expect(Date.parse(cancelling.updated_at ?? '')).toBeGreaterThanOrEqual(before - 1_000);
      expect((await storage.tokens.findById(token.id))?.updated_at).toBe(cancelling.updated_at);
    });

    it('keeps two cancelled tokens of one terminal within the unique indexes', async () => {
      const { storage } = getSubject();
      const first = await activated(storage, 'CANCELLED-1');
      const second = await activated(storage, 'CANCELLED-2', '223456789');

      await storage.tokens.update(first.id, cancelledChanges('CANCELLED-1'));
      const cancelled = await storage.tokens.update(second.id, cancelledChanges('CANCELLED-2'));

      expect(cancelled).toMatchObject({ pos_id: CONTRACT_POS_ID, status: TokenStatus.Cancelled });
      expect((await storage.tokens.findById(first.id))?.status).toBe(TokenStatus.Cancelled);
    });
  });
}
