import { describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import type { GetContractSubject } from './types';

export function runTransactionsContract(getSubject: GetContractSubject): void {
  describe('transactions.create / findById', () => {
    it('persists and retrieves a transaction by id', async () => {
      const { storage } = getSubject();
      const created = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-001',
        merchantSession: 'SES-CONTRACT-001',
        amount: 2500,
      });

      expect(created.id).toBeTypeOf('number');
      expect(created.merchant_ref).toBe('REF-CONTRACT-001');
      expect(created.merchant_session).toBe('SES-CONTRACT-001');
      expect(created.amount).toBe(2500);
      expect(created.status).toBe('pending');

      const found = await storage.transactions.findById(created.id);

      expect(found).not.toBeNull();
      expect(found?.id).toBe(created.id);
      expect(found?.merchant_ref).toBe('REF-CONTRACT-001');
      expect(found?.status).toBe('pending');
    });

    it('returns null for a missing id', async () => {
      const { storage } = getSubject();
      const found = await storage.transactions.findById(999_999_999);

      expect(found).toBeNull();
    });
  });

  describe('transaction() unit-of-work rollback', () => {
    it('rolls back changes when the callback throws', async () => {
      const { storage } = getSubject();
      const tx = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-ROLLBACK',
        merchantSession: 'SES-CONTRACT-ROLLBACK',
        amount: 1000,
      });

      await expect(
        storage.transaction(async (unit) => {
          await unit.transactions.update(tx.id, { status: 'completed' });
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');

      const after = await storage.transactions.findById(tx.id);

      expect(after?.status).toBe('pending');
    });
  });

  describe('transactions.list', () => {
    it('bounds result count and returns newest first', async () => {
      const { storage } = getSubject();
      for (let i = 0; i < 5; i += 1) {
        await storage.transactions.create({
          merchantRef: `REF-LIST-${i}`,
          merchantSession: `SES-LIST-${i}`,
          amount: 100 * (i + 1),
        });
      }

      const rows = await storage.transactions.list({ limit: 3 });

      expect(rows.length).toBeLessThanOrEqual(3);
      expect(rows[0]?.merchant_ref).toBe('REF-LIST-4');
      expect(rows[1]?.merchant_ref).toBe('REF-LIST-3');
      expect(rows[2]?.merchant_ref).toBe('REF-LIST-2');
    });
  });

  describe('transactions.listPendingForReconciliation', () => {
    it('uses pending status regardless of the callback message type', async () => {
      const { storage } = getSubject();
      const pending = await storage.transactions.create({
        merchantRef: 'reconcile-unknown-ref',
        merchantSession: 'reconcile-unknown-session',
        amount: 1000,
      });
      const finalized = await storage.transactions.create({
        merchantRef: 'reconcile-final-ref',
        merchantSession: 'reconcile-final-session',
        amount: 1000,
      });
      await storage.transactions.update(pending.id, { message_type: 'Z' });
      await storage.transactions.update(finalized.id, { status: 'completed' });

      const now = Date.now();
      const cutoff = new Date(now + 60000).toISOString();
      const expired = new Date(now - 60000).toISOString();
      expect(await storage.transactions.listPendingForReconciliation(cutoff, 1)).toMatchObject([
        { id: pending.id, status: 'pending', message_type: 'Z' },
      ]);
      expect(await storage.transactions.listPendingForReconciliation(expired, 1)).toEqual([]);
    });
  });

  describe('transactions.findByIdForUpdate', () => {
    it('returns the row when it exists', async () => {
      const { storage } = getSubject();
      const created = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-LOCK',
        merchantSession: 'SES-CONTRACT-LOCK',
        amount: 750,
      });

      const row = await storage.transactions.findByIdForUpdate(created.id);

      expect(row).not.toBeNull();
      expect(row?.id).toBe(created.id);
      expect(row?.status).toBe('pending');
    });

    it('returns null for a missing id', async () => {
      const { storage } = getSubject();
      const row = await storage.transactions.findByIdForUpdate(999_999_999);

      expect(row).toBeNull();
    });
  });

  describe('encrypted columns and posId', () => {
    it('stores posId and round-trips encrypted request metadata', async () => {
      const { storage } = getSubject();
      const created = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-POS',
        merchantSession: 'SES-CONTRACT-POS',
        posId: '90051',
        amount: 1200,
      });

      expect((await storage.transactions.findById(created.id))?.pos_id).toBe('90051');

      const service = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-SERVICE',
        merchantSession: 'SES-CONTRACT-SERVICE',
        amount: 800,
        transactionCode: '2',
        entityCode: '10010',
        referenceNumber: '123456789',
      });

      expect(service.entity_code).toBe('10010');
      expect(service.reference_number).toBe('123456789');
      expect(service.tokenized).toBe(false);
      expect((await storage.transactions.findById(service.id))?.entity_code).toBe('10010');
      expect((await storage.transactions.findById(service.id))?.reference_number).toBe('123456789');

      const tokenized = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-TOKEN',
        merchantSession: 'SES-CONTRACT-TOKEN',
        amount: 800,
        transactionCode: '2',
        tokenized: true,
      });
      const card = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-CARD',
        merchantSession: 'SES-CONTRACT-CARD',
        amount: 800,
        transactionCode: '2',
        tokenized: false,
      });

      expect(tokenized.transaction_code).toBe(card.transaction_code);
      expect(tokenized.tokenized).toBe(true);
      expect(card.tokenized).toBe(false);
      expect((await storage.transactions.findById(tokenized.id))?.tokenized).toBe(true);
      expect((await storage.transactions.findById(card.id))?.tokenized).toBe(false);

      await storage.requestMetadata.create({
        transaction_id: created.id,
        ip_address: '203.0.113.7',
        custom_metadata: { payload: { amount: 1200 }, headers: { host: 'shop.test' } },
      });

      const [metadata] = await storage.requestMetadata.listByTransaction(created.id);

      expect(metadata?.ip_address).toBe('203.0.113.7');
      expect(metadata?.custom_metadata).toEqual({
        payload: { amount: 1200 },
        headers: { host: 'shop.test' },
      });
    });

    it('updates the service reference columns', async () => {
      const { storage } = getSubject();
      const created = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-SERVICE-UPDATE',
        merchantSession: 'SES-CONTRACT-SERVICE-UPDATE',
        amount: 800,
        transactionCode: '2',
      });

      const updated = await storage.transactions.update(created.id, {
        entity_code: '01001',
        reference_number: '000000123',
      });

      expect(updated.entity_code).toBe('01001');
      expect(updated.reference_number).toBe('000000123');
      expect((await storage.transactions.findById(created.id))?.entity_code).toBe('01001');
    });

    it('updates the currency column', async () => {
      const { storage } = getSubject();
      const created = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-CURRENCY-UPDATE',
        merchantSession: 'SES-CONTRACT-CURRENCY-UPDATE',
        amount: 800,
        currency: '',
      });

      const updated = await storage.transactions.update(created.id, { currency: '978' });

      expect(updated.currency).toBe('978');
      expect((await storage.transactions.findById(created.id))?.currency).toBe('978');
    });

    it('logs payload changes and reads them back decrypted', async () => {
      const subject = getSubject();
      const { storage } = subject;
      const created = await storage.transactions.create({
        merchantRef: 'REF-CONTRACT-LOG',
        merchantSession: 'SES-CONTRACT-LOG',
        amount: 900,
        payload: { posID: '90051' },
      });

      await storage.transactions.update(created.id, { payload: { posID: '90051', refunds: [1] } });

      const [entry] = await storage.transactionLogs.listByTransaction(created.id);

      expect(entry?.changed_attributes).toEqual(['payload']);
      expect(
        await subject.storedJsonType(
          DEFAULT_TABLES.transactionLogs,
          'changed_attributes',
          entry?.id ?? 0,
        ),
      ).toBe('array');
      expect(
        await subject.storedJsonType(DEFAULT_TABLES.transactionLogs, 'new_values', entry?.id ?? 0),
      ).toBe('object');
      expect(entry?.old_values).toMatchObject({ payload: { posID: '90051' } });
      expect(entry?.new_values).toMatchObject({ payload: { posID: '90051', refunds: [1] } });
    });
  });
}
