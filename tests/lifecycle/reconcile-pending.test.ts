import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import {
  createPendingTransaction,
  createReconcilingSisp,
  createUnconfiguredSisp,
  fetchMock,
  gatewayResponds,
} from '../helpers/reconciliation';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createReconcilingSisp();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await sisp.destroy();
});

describe('reconcilePending', () => {
  it('reconciles old pending transactions up to the limit', async () => {
    await createPendingTransaction(sisp, 'R1', 10);
    await createPendingTransaction(sisp, 'R2', 20);
    await createPendingTransaction(sisp, 'R3', 1);
    gatewayResponds({ result: true, transactionSuccess: true });

    const result = await sisp.reconcilePending({ limit: 1 });

    expect(result).toEqual({ skipped: false, checked: 1, reconciled: 1 });

    const oldest = await sisp.models.transactions.findByRef('R2');

    expect(oldest?.status).toBe('completed');
    expect((await sisp.models.transactions.findByRef('R1'))?.status).toBe('pending');
  });

  it('reconciles a pending transaction with an unknown callback code, but skips recent rows', async () => {
    const withMessage = await createPendingTransaction(sisp, 'R4', 30);
    await sisp.models.transactions.update(withMessage.id, { message_type: 'Z' });
    await createPendingTransaction(sisp, 'R5', 1);
    gatewayResponds({ result: false });

    expect(await sisp.reconcilePending()).toEqual({ skipped: false, checked: 1, reconciled: 0 });
    expect(await sisp.models.transactions.findByRef('R4')).toMatchObject({
      status: 'pending',
      message_type: 'Z',
    });

    gatewayResponds({ result: true, transactionSuccess: true });
    expect(await sisp.reconcilePending()).toEqual({ skipped: false, checked: 1, reconciled: 1 });
    expect(await sisp.models.transactions.findByRef('R4')).toMatchObject({
      status: 'completed',
      message_type: 'Z',
    });
    expect(await sisp.models.transactions.findByRef('R5')).toMatchObject({ status: 'pending' });
  });

  it('does not count a transaction finalized elsewhere during the lookup', async () => {
    const transaction = await createPendingTransaction(sisp);
    const event = vi.fn();
    sisp.on('transaction:reconciled', event);
    fetchMock.mockImplementationOnce(async () => {
      await sisp.models.transactions.update(transaction.id, { status: 'completed' });
      return new Response(JSON.stringify({ result: true, transactionSuccess: false }));
    });

    expect(await sisp.reconcilePending()).toEqual({ skipped: false, checked: 1, reconciled: 0 });
    expect(await sisp.models.transactions.findById(transaction.id)).toMatchObject({
      status: 'completed',
    });
    expect(event).not.toHaveBeenCalled();
  });

  it('skips entirely when reconciliation is disabled and not forced', async () => {
    const disabled = await createUnconfiguredSisp();

    expect(await disabled.reconcilePending()).toEqual({
      skipped: true,
      checked: 0,
      reconciled: 0,
    });
    await disabled.destroy();
  });
});

describe('transaction:reconciled', () => {
  it('emits a reconciled result after saving the transaction and invoice', async () => {
    const transaction = await createPendingTransaction(sisp);
    const payload = { request: { token: 'fixture-reconcile', operation: 'purchase' } };
    await sisp.models.transactions.update(transaction.id, { payload });
    await sisp.models.invoices.createForTransaction(transaction);
    const event = vi.fn();
    const callback = vi.fn();
    sisp.on('transaction:reconciled', event);
    sisp.on('payment:completed', callback);
    gatewayResponds({ result: true, transactionSuccess: true });

    await sisp.reconcilePending();

    expect(event).toHaveBeenCalledExactlyOnceWith({
      transaction: expect.objectContaining({
        id: transaction.id,
        status: 'completed',
        payload: expect.objectContaining({ request: { operation: 'purchase' } }),
      }),
    });
    expect(await sisp.models.invoices.findByTransaction(transaction.id)).toMatchObject({
      status: 'paid',
    });
    expect(callback).not.toHaveBeenCalled();
  });

  it('emits a failed result once even when stale pending records are reconciled concurrently', async () => {
    const transaction = await createPendingTransaction(sisp);
    const event = vi.fn();
    sisp.on('transaction:reconciled', event);
    gatewayResponds({ result: true, transactionSuccess: false });

    const results = await Promise.all([
      sisp.reconcileTransactionStatus(transaction),
      sisp.reconcileTransactionStatus(transaction),
    ]);

    expect(results.map(({ status }) => status)).toEqual(['failed', 'failed']);
    expect(event).toHaveBeenCalledExactlyOnceWith({
      transaction: expect.objectContaining({ id: transaction.id, status: 'failed' }),
    });
  });

  it('does not overwrite a final state saved while a status lookup is in progress', async () => {
    const transaction = await createPendingTransaction(sisp);
    const event = vi.fn();
    sisp.on('transaction:reconciled', event);
    fetchMock.mockImplementationOnce(async () => {
      await sisp.models.transactions.update(transaction.id, { status: 'completed' });
      return new Response(JSON.stringify({ result: true, transactionSuccess: false }), {
        headers: { 'content-type': 'application/json' },
      });
    });

    expect((await sisp.reconcileTransactionStatus(transaction)).status).toBe('completed');
    expect(event).not.toHaveBeenCalled();
  });

  it('does not emit a result when the gateway cannot confirm a status', async () => {
    const transaction = await createPendingTransaction(sisp);
    const event = vi.fn();
    sisp.on('transaction:reconciled', event);

    for (const response of [
      { result: false },
      { result: true },
      { result: true, transactionSuccess: 'false' },
    ]) {
      gatewayResponds(response);
      expect((await sisp.reconcileTransactionStatus(transaction)).status).toBe('pending');
    }
    expect(event).not.toHaveBeenCalled();
  });
});
