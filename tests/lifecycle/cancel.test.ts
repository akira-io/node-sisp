import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { TransactionStateError } from '../../src/domain/errors/exceptions';
import { sispRoutes } from '../../src/presentation/express';
import { request } from '../helpers/request';

let sisp: Sisp;
let app: express.Express;

beforeEach(async () => {
  sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'app-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });

  app = express();
  app.use('/sisp', sispRoutes(sisp));
});

afterEach(async () => {
  await sisp.destroy();
});

async function createTransaction(status: 'pending' | 'completed' | 'refunded' = 'pending') {
  const transaction = await sisp.models.transactions.create({
    merchantRef: 'R20260612100000',
    merchantSession: 'S20260612100000',
    amount: 1500,
  });

  if (status === 'pending') {
    return transaction;
  }

  return sisp.models.transactions.update(transaction.id, { status });
}

describe('cancel transaction', () => {
  it('cancels a pending transaction and emits transaction:cancelled', async () => {
    const transaction = await createTransaction();
    const cancelled = vi.fn();
    sisp.on('transaction:cancelled', cancelled);

    const payload = { request: { token: 'fixture-cancel', operation: 'purchase' } };
    const stored = await sisp.models.transactions.update(transaction.id, { payload });
    const result = await sisp.cancel(stored, 'changed_mind');
    expect(result.payload).toEqual(payload);

    expect(result.status).toBe('cancelled');
    expect(result.message_type).toBe('cancelled');
    expect(result.merchant_response).toBe('changed_mind');
    expect(result.cancelled_at).not.toBeNull();
    expect(cancelled).toHaveBeenCalledWith({
      transaction: { ...result, payload: { request: { operation: 'purchase' } } },
      reason: 'changed_mind',
    });

    const logs = await sisp.models.transactionLogs.listByTransaction(transaction.id);

    expect(logs.at(-1)?.source).toBe('cancel');
  });

  it('refuses to cancel completed transactions', async () => {
    const transaction = await createTransaction('completed');

    await expect(sisp.cancel(transaction)).rejects.toThrow(TransactionStateError);
    await expect(sisp.cancel(transaction)).rejects.toThrow(
      "Transaction with status 'completed' cannot be cancelled.",
    );
  });

  it('refuses to cancel refunded transactions and keeps the refunded state', async () => {
    const transaction = await createTransaction('refunded');
    const cancelled = vi.fn();
    sisp.on('transaction:cancelled', cancelled);

    await expect(sisp.cancel(transaction)).rejects.toThrow(
      "Transaction with status 'refunded' cannot be cancelled.",
    );

    const stored = await sisp.models.transactions.findById(transaction.id);

    expect(stored?.status).toBe('refunded');
    expect(stored?.cancelled_at).toBeNull();
    expect(cancelled).not.toHaveBeenCalled();
  });

  it('returns 400 on the signed route for a refunded transaction', async () => {
    const transaction = await createTransaction('refunded');
    const url = sisp.signedCancelUrl(transaction.merchant_ref);

    const response = await request(app).get(url).expect(400);

    expect(response.body.message).toContain('cannot be cancelled');

    const stored = await sisp.models.transactions.findById(transaction.id);

    expect(stored?.status).toBe('refunded');
  });

  it('cancels through the signed route and redirects to the result page', async () => {
    const transaction = await createTransaction();
    const url = sisp.signedCancelUrl(transaction.merchant_ref);

    const response = await request(app).get(url).expect(302);

    expect(response.headers.location).toContain('/sisp/callback?');
    expect(response.headers.location).toContain(`transaction=${transaction.id}`);
    expect(response.headers.location).toContain('signature=');
    expect(response.headers.location).not.toContain('ref=');

    const updated = await sisp.models.transactions.findById(transaction.id);

    expect(updated?.status).toBe('cancelled');
    await request(app).get(url).expect(403);
  });

  it('rejects tampered signatures', async () => {
    const transaction = await createTransaction();
    const url = sisp.signedCancelUrl(transaction.merchant_ref).replace('R2026', 'R2027');

    await request(app).get(url).expect(403);
  });

  it('returns 404 for unknown transactions', async () => {
    const url = sisp.signedCancelUrl('R-missing');

    await request(app).get(url).expect(404);
  });

  it('returns 400 when the transaction cannot be cancelled', async () => {
    const transaction = await createTransaction('completed');
    const url = sisp.signedCancelUrl(transaction.merchant_ref);

    const response = await request(app).get(url).expect(400);

    expect(response.body.message).toContain('cannot be cancelled');
  });
});

describe('user cancellation callback', () => {
  function cancelCallback(merchantRef: string, merchantSession: string, field = 'UserCancelled') {
    return sisp.handlers.handleCallback({
      ip: '127.0.0.1',
      method: 'POST',
      path: '/sisp/callback',
      headers: {},
      query: {},
      body: { merchantRef, merchantSession, [field]: 'true' },
    });
  }

  it.each([
    'UserCancelled',
    'userCancelled',
  ])('cancels the transaction when the flag arrives as %s', async (field) => {
    const transaction = await createTransaction();
    const cancelled = vi.fn();
    sisp.on('transaction:cancelled', cancelled);

    await cancelCallback(transaction.merchant_ref, transaction.merchant_session, field);

    const reloaded = await sisp.models.transactions.findById(transaction.id);

    expect(reloaded?.status).toBe('cancelled');
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it('cancels the transaction and emits transaction:cancelled and callback:rejected', async () => {
    const transaction = await createTransaction();
    const cancelled = vi.fn();
    const rejected = vi.fn();
    sisp.on('transaction:cancelled', cancelled);
    sisp.on('callback:rejected', rejected);

    const result = await cancelCallback(transaction.merchant_ref, transaction.merchant_session);

    expect(result.type).toBe('redirect');

    const stored = await sisp.models.transactions.findById(transaction.id);

    expect(stored?.status).toBe('cancelled');
    expect(stored?.merchant_response).toBe('user_cancelled');
    expect(cancelled).toHaveBeenCalledOnce();
    expect(rejected).toHaveBeenCalledOnce();
    expect(rejected.mock.calls[0]?.[0].reason).toBe('user_cancelled');
  });

  it('redirects without error for an unknown transaction and does not emit callback:rejected', async () => {
    const cancelled = vi.fn();
    const rejected = vi.fn();
    sisp.on('transaction:cancelled', cancelled);
    sisp.on('callback:rejected', rejected);

    const result = await cancelCallback('R-missing', 'S-missing');

    expect(result.type).toBe('redirect');
    expect(cancelled).not.toHaveBeenCalled();
    expect(rejected).not.toHaveBeenCalled();
  });

  it('does not cancel or emit callback:rejected for an already-settled transaction', async () => {
    const transaction = await createTransaction('completed');
    const cancelled = vi.fn();
    const rejected = vi.fn();
    sisp.on('transaction:cancelled', cancelled);
    sisp.on('callback:rejected', rejected);

    const result = await cancelCallback(transaction.merchant_ref, transaction.merchant_session);

    expect(result.type).toBe('redirect');
    expect(cancelled).not.toHaveBeenCalled();
    expect(rejected).not.toHaveBeenCalled();

    const stored = await sisp.models.transactions.findById(transaction.id);

    expect(stored?.status).toBe('completed');
  });
});
