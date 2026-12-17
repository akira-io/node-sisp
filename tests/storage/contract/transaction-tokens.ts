import { describe, expect, it } from 'vitest';
import type { SispStorage } from '../../../src/core/contracts/storage';
import type { TransactionStatus } from '../../../src/domain/enums/transaction-status';
import type { GetContractSubject } from './types';

async function payment(
  storage: SispStorage,
  reference: string,
  tokenId: number | null,
  amount: number | string,
  status: TransactionStatus,
): Promise<void> {
  const created = await storage.transactions.create({
    merchantRef: `REF-USAGE-${reference}`,
    merchantSession: `SES-USAGE-${reference}`,
    amount,
    transactionCode: '6',
    tokenized: tokenId !== null,
    tokenId,
  });

  if (status !== 'pending') {
    await storage.transactions.update(created.id, { status });
  }
}

export function runTransactionTokensContract(getSubject: GetContractSubject): void {
  describe('transactions token_id', () => {
    it('stores the stored token a transaction was paid with', async () => {
      const { storage } = getSubject();
      const linked = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-TOKEN-ID',
        merchantSession: 'SES-CONTRACT-TOKEN-ID',
        amount: 1200,
        transactionCode: '6',
        tokenized: true,
        tokenId: 9_007_199_254,
      });
      const card = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-NO-TOKEN',
        merchantSession: 'SES-CONTRACT-NO-TOKEN',
        amount: 1200,
      });

      expect(linked.token_id).toBe(9_007_199_254);
      expect((await storage.transactions.findById(linked.id))?.token_id).toBe(9_007_199_254);
      expect(card.token_id).toBeNull();
      expect((await storage.transactions.findById(card.id))?.token_id).toBeNull();
    });

    it('keeps token_id when the transaction is updated', async () => {
      const { storage } = getSubject();
      const created = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-TOKEN-UPD',
        merchantSession: 'SES-CONTRACT-TOKEN-UPD',
        amount: 300,
        tokenId: 77,
      });

      const updated = await storage.transactions.update(created.id, { status: 'completed' });

      expect(updated.token_id).toBe(77);
    });
  });

  describe('transactions.tokenUsage', () => {
    it('counts and sums only the completed and refunded payments of each token', async () => {
      const { storage } = getSubject();

      await payment(storage, 'A1', 1, 1000, 'completed');
      await payment(storage, 'A2', 1, '250.55', 'completed');
      await payment(storage, 'A3', 1, 400, 'pending');
      await payment(storage, 'A4', 1, 900, 'failed');
      await payment(storage, 'A5', 1, 120, 'refunded');
      await payment(storage, 'A6', 1, 80, 'cancelled');
      await payment(storage, 'B1', 2, 700, 'completed');
      await payment(storage, 'B2', 2, 300, 'pending');
      await payment(storage, 'B3', 2, 50, 'failed');
      await payment(storage, 'C1', null, 5000, 'completed');
      await payment(storage, 'C2', null, 600, 'refunded');

      expect(await storage.transactions.tokenUsage(1)).toEqual({ count: 3, totalCents: 137_055 });
      expect(await storage.transactions.tokenUsage(2)).toEqual({ count: 1, totalCents: 70_000 });
    });

    it('reports no usage for a token without completed or refunded payments', async () => {
      const { storage } = getSubject();

      await payment(storage, 'D1', 3, 800, 'pending');
      await payment(storage, 'D2', 3, 200, 'cancelled');

      expect(await storage.transactions.tokenUsage(3)).toEqual({ count: 0, totalCents: 0 });
      expect(await storage.transactions.tokenUsage(404)).toEqual({ count: 0, totalCents: 0 });
    });
  });
}
