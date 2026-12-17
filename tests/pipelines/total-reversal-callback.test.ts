import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { createSideEffectSisp, settledTransaction } from '../helpers/side-effect-sisp';
import { signedCallback } from './callback-pipeline-harness';

const merchantRef = 'R20260612100000';
const merchantSession = 'S20260612100000';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSideEffectSisp(vi.fn());
});

afterEach(async () => {
  await sisp.destroy();
});

async function completedPayment() {
  const transaction = await settledTransaction(sisp, merchantRef, merchantSession);
  const { transaction: completed } = await sisp.handleCallback(signedCallback());

  expect(completed.status).toBe('completed');

  return transaction;
}

async function preparedTotalRefund() {
  const transaction = await completedPayment();
  const current = await sisp.models.transactions.findById(transaction.id);

  if (current === null) throw new Error('transaction missing');

  return sisp.refund(current).full().reason('customer_request').process();
}

function totalReversal(overrides: Record<string, unknown> = {}, omitted: string[] = []) {
  return signedCallback(
    {
      messageType: '10',
      transactionCode: '4',
      merchantResp: '',
      merchantRespMessageID: 'REV-MSG-0001',
      merchantRespTimeStamp: '2026-06-13 09:00:00',
      ...overrides,
    },
    omitted,
  );
}

function listen() {
  const events = {
    refunded: vi.fn(),
    completed: vi.fn(),
    failed: vi.fn(),
    pending: vi.fn(),
    verified: vi.fn(),
    rejected: vi.fn(),
  };
  sisp.on('transaction:refunded', events.refunded);
  sisp.on('payment:completed', events.completed);
  sisp.on('payment:failed', events.failed);
  sisp.on('payment:pending', events.pending);
  sisp.on('callback:verified', events.verified);
  sisp.on('callback:rejected', events.rejected);

  return events;
}

function refundEntries(payload: unknown): Array<Record<string, unknown>> {
  return (payload as { refunds: Array<Record<string, unknown>> }).refunds;
}

describe('total reversal callback', () => {
  it.each([
    ['with transactionCode 4', [] as string[]],
    ['without transactionCode', ['transactionCode']],
  ])('settles a prepared total refund as refunded %s', async (_label, omitted) => {
    const prepared = await preparedTotalRefund();
    const events = listen();
    const payload = totalReversal({}, omitted);

    const outcome = await sisp.handleCallback(payload);

    const stored = await sisp.models.transactions.findById(prepared.id);
    expect(outcome).toMatchObject({ verified: true, status: 'refunded', reason: null });
    expect(stored?.status).toBe('refunded');
    expect(stored?.refunded_at).not.toBeNull();
    expect(stored?.message_type).toBe('8');
    expect(refundEntries(stored?.payload)[0]).toMatchObject({
      submissionStatus: 'confirmed',
      gatewayMessageId: 'REV-MSG-0001',
    });
    expect(events.refunded).toHaveBeenCalledExactlyOnceWith({
      transaction: expect.objectContaining({ id: prepared.id, status: 'refunded' }),
      amount: 1500,
      reason: 'customer_request',
    });
    expect(events.completed).not.toHaveBeenCalled();
    expect(events.failed).not.toHaveBeenCalled();
    expect(events.pending).not.toHaveBeenCalled();
    expect(events.verified).toHaveBeenCalledExactlyOnceWith({
      payload,
      status: 'refunded',
      reason: null,
    });
  });

  it('does not complete or refund on messageType 10 under transactionCode 1', async () => {
    const prepared = await preparedTotalRefund();
    const before = await sisp.models.transactions.findById(prepared.id);
    const events = listen();

    const outcome = await sisp.handleCallback(totalReversal({ transactionCode: '1' }));

    expect(outcome).toMatchObject({
      verified: false,
      status: null,
      reason: CallbackRejectionReasons.UnsupportedReversal,
    });
    expect(await sisp.models.transactions.findById(prepared.id)).toEqual(before);
    expect(events.refunded).not.toHaveBeenCalled();
    expect(events.completed).not.toHaveBeenCalled();
  });

  it('rejects a reversal whose fingerprint does not verify', async () => {
    const prepared = await preparedTotalRefund();
    const before = await sisp.models.transactions.findById(prepared.id);
    const events = listen();

    const outcome = await sisp.handleCallback({ ...totalReversal(), fingerprint: 'forged' });

    expect(outcome.reason).toBe(CallbackRejectionReasons.InvalidFingerprint);
    expect(await sisp.models.transactions.findById(prepared.id)).toEqual(before);
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('rejects a reversal for a payment with no prepared refund', async () => {
    const transaction = await completedPayment();
    const before = await sisp.models.transactions.findById(transaction.id);
    const events = listen();

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome).toMatchObject({
      verified: false,
      status: null,
      reason: CallbackRejectionReasons.UnmatchedReversal,
    });
    expect(await sisp.models.transactions.findById(transaction.id)).toEqual(before);
    expect(events.refunded).not.toHaveBeenCalled();
    expect(events.completed).not.toHaveBeenCalled();
  });

  it('rejects a total reversal when only a partial refund was prepared', async () => {
    const transaction = await completedPayment();
    const current = await sisp.models.transactions.findById(transaction.id);
    if (current === null) throw new Error('transaction missing');
    await sisp.refund(current).amount(500).process();
    const events = listen();

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome.reason).toBe(CallbackRejectionReasons.UnmatchedReversal);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('completed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('rejects a reversal for a payment that never completed', async () => {
    const transaction = await settledTransaction(sisp, merchantRef, merchantSession);
    const events = listen();

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome.reason).toBe(CallbackRejectionReasons.UnmatchedReversal);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('pending');
    expect(events.refunded).not.toHaveBeenCalled();
    expect(events.completed).not.toHaveBeenCalled();
  });

  it('rejects a reversal whose amount differs from the prepared refund', async () => {
    const prepared = await preparedTotalRefund();
    const events = listen();

    const outcome = await sisp.handleCallback(
      totalReversal({ merchantRespPurchaseAmount: '1499' }),
    );

    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('treats a repeated reversal callback as a replay', async () => {
    const prepared = await preparedTotalRefund();
    const events = listen();
    const payload = totalReversal();
    await sisp.handleCallback(payload);
    const settled = await sisp.models.transactions.findById(prepared.id);

    const outcome = await sisp.handleCallback(payload);

    expect(outcome).toMatchObject({
      verified: false,
      status: null,
      reason: CallbackRejectionReasons.Replayed,
      replay: true,
    });
    expect(await sisp.models.transactions.findById(prepared.id)).toEqual(settled);
    expect(events.refunded).toHaveBeenCalledTimes(1);
    expect(events.completed).not.toHaveBeenCalled();
  });
});
