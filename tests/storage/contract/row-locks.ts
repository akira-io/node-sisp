import { describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import type { SispStorage, SispStorageTx } from '../../../src/core/contracts/storage';
import { whileUnitHolds } from './lock-window';
import type { GetContractSubject } from './types';

const REF = 'REF-CONTRACT-ROW-LOCK';
const SESSION = 'SES-CONTRACT-ROW-LOCK';
const NO_ROW_LOCKS = 'this dialect does not take row locks';

const lockTransaction = (unit: SispStorageTx) =>
  unit.transactions.findByRefAndSessionForUpdate(REF, SESSION);
const lockAttempt = (unit: SispStorageTx) =>
  unit.transactionAttempts.findByRefAndSessionForUpdate(REF, SESSION);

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
        return context.skip(NO_ROW_LOCKS);
      }

      const { transaction } = await createAttempted(storage);

      const { settledWhileLocked, result } = await whileRowLocked(
        DEFAULT_TABLES.transactions,
        transaction.id,
        () => storage.transaction(lockTransaction),
      );

      expect(settledWhileLocked).toBe(false);
      expect(result?.id).toBe(transaction.id);
    });

    it('holds the row against itself until its transaction ends', async (context) => {
      const { storage, whileRowLocked } = getSubject();

      if (!whileRowLocked) {
        return context.skip(NO_ROW_LOCKS);
      }

      const { transaction } = await createAttempted(storage);

      const { settledWhileLocked, result } = await whileUnitHolds(storage, lockTransaction, () =>
        storage.transaction(lockTransaction),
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
        return context.skip(NO_ROW_LOCKS);
      }

      const { attempt } = await createAttempted(storage);

      const { settledWhileLocked, result } = await whileRowLocked(
        DEFAULT_TABLES.transactionAttempts,
        attempt.id,
        () => storage.transaction(lockAttempt),
      );

      expect(settledWhileLocked).toBe(false);
      expect(result?.id).toBe(attempt.id);
    });

    it('holds the attempt against itself until its transaction ends', async (context) => {
      const { storage, whileRowLocked } = getSubject();

      if (!whileRowLocked) {
        return context.skip(NO_ROW_LOCKS);
      }

      const { attempt } = await createAttempted(storage);

      const { settledWhileLocked, result } = await whileUnitHolds(storage, lockAttempt, () =>
        storage.transaction(lockAttempt),
      );

      expect(settledWhileLocked).toBe(false);
      expect(result?.id).toBe(attempt.id);
    });
  });
}
