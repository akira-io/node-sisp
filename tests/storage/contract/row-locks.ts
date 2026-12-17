import { describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import type { SispStorage } from '../../../src/core/contracts/storage';
import type { GetContractSubject } from './types';

const REF = 'REF-CONTRACT-ROW-LOCK';
const SESSION = 'SES-CONTRACT-ROW-LOCK';

async function createAttempted(storage: SispStorage) {
  const transaction = await storage.transactions.create({
    merchantRef: REF,
    merchantSession: SESSION,
    amount: 750,
  });
  const attempt = await storage.transactionAttempts.createFromTransaction(transaction);

  return { transaction, attempt };
}

export function runRowLocksContract(getSubject: GetContractSubject): void {
  describe('transactions.findByRefAndSessionForUpdate', () => {
    it('returns only the row matching both identifiers inside a transaction', async () => {
      const { storage } = getSubject();
      const { transaction } = await createAttempted(storage);

      const [found, otherSession, otherRef] = await storage.transaction(async (unit) => [
        await unit.transactions.findByRefAndSessionForUpdate(REF, SESSION),
        await unit.transactions.findByRefAndSessionForUpdate(REF, 'SES-MISSING'),
        await unit.transactions.findByRefAndSessionForUpdate('REF-MISSING', SESSION),
      ]);

      expect(found?.id).toBe(transaction.id);
      expect(otherSession).toBeNull();
      expect(otherRef).toBeNull();
    });

    it('waits while another transaction holds the row', async (context) => {
      const { storage, whileRowLocked } = getSubject();

      if (!whileRowLocked) {
        return context.skip('this dialect does not take row locks');
      }

      const { transaction } = await createAttempted(storage);

      const { settledWhileLocked, result } = await whileRowLocked(
        DEFAULT_TABLES.transactions,
        transaction.id,
        () =>
          storage.transaction((unit) =>
            unit.transactions.findByRefAndSessionForUpdate(REF, SESSION),
          ),
      );

      expect(settledWhileLocked).toBe(false);
      expect(result?.id).toBe(transaction.id);
    });
  });

  describe('transactionAttempts.findByRefAndSessionForUpdate', () => {
    it('returns only the attempt matching both identifiers inside a transaction', async () => {
      const { storage } = getSubject();
      const { transaction, attempt } = await createAttempted(storage);

      const [found, otherSession, otherRef] = await storage.transaction(async (unit) => [
        await unit.transactionAttempts.findByRefAndSessionForUpdate(REF, SESSION),
        await unit.transactionAttempts.findByRefAndSessionForUpdate(REF, 'SES-MISSING'),
        await unit.transactionAttempts.findByRefAndSessionForUpdate('REF-MISSING', SESSION),
      ]);

      expect(found?.id).toBe(attempt.id);
      expect(found?.transaction_id).toBe(transaction.id);
      expect(otherSession).toBeNull();
      expect(otherRef).toBeNull();
    });

    it('waits while another transaction holds the attempt', async (context) => {
      const { storage, whileRowLocked } = getSubject();

      if (!whileRowLocked) {
        return context.skip('this dialect does not take row locks');
      }

      const { attempt } = await createAttempted(storage);

      const { settledWhileLocked, result } = await whileRowLocked(
        DEFAULT_TABLES.transactionAttempts,
        attempt.id,
        () =>
          storage.transaction((unit) =>
            unit.transactionAttempts.findByRefAndSessionForUpdate(REF, SESSION),
          ),
      );

      expect(settledWhileLocked).toBe(false);
      expect(result?.id).toBe(attempt.id);
    });
  });
}
