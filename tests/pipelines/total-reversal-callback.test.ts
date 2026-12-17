import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import {
  completedPayment,
  listenToSettlement,
  preparedTotalRefund,
  refundEntriesOf,
  reversalRef,
  reversalSession,
  totalReversal,
} from '../helpers/reversal';
import { createSideEffectSisp, settledTransaction } from '../helpers/side-effect-sisp';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSideEffectSisp(vi.fn());
});

afterEach(async () => {
  await sisp.destroy();
});

describe('total reversal callback', () => {
  it.each([
    ['with transactionCode 4', [] as string[]],
    ['without transactionCode', ['transactionCode']],
  ])('settles a prepared total refund as refunded %s', async (_label, omitted) => {
    const prepared = await preparedTotalRefund(sisp);
    const events = listenToSettlement(sisp);
    const payload = totalReversal({}, omitted);

    const outcome = await sisp.handleCallback(payload);

    const stored = await sisp.models.transactions.findById(prepared.id);
    expect(outcome).toMatchObject({ verified: true, status: 'refunded', reason: null });
    expect(stored?.status).toBe('refunded');
    expect(stored?.refunded_at).not.toBeNull();
    expect(stored?.message_type).toBe('8');
    expect(refundEntriesOf(stored?.payload)[0]).toMatchObject({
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
    const prepared = await preparedTotalRefund(sisp);
    const before = await sisp.models.transactions.findById(prepared.id);
    const events = listenToSettlement(sisp);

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
    const prepared = await preparedTotalRefund(sisp);
    const before = await sisp.models.transactions.findById(prepared.id);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback({ ...totalReversal(), fingerprint: 'forged' });

    expect(outcome.reason).toBe(CallbackRejectionReasons.InvalidFingerprint);
    expect(await sisp.models.transactions.findById(prepared.id)).toEqual(before);
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('rejects a reversal for a payment with no prepared refund', async () => {
    const transaction = await completedPayment(sisp);
    const before = await sisp.models.transactions.findById(transaction.id);
    const events = listenToSettlement(sisp);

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
    const transaction = await completedPayment(sisp);
    const current = await sisp.models.transactions.findById(transaction.id);
    if (current === null) throw new Error('transaction missing');
    await sisp.refund(current).amount(500).process();
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome.reason).toBe(CallbackRejectionReasons.UnmatchedReversal);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('completed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('rejects a reversal for a payment that never completed', async () => {
    const transaction = await settledTransaction(sisp, reversalRef, reversalSession);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome.reason).toBe(CallbackRejectionReasons.UnmatchedReversal);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('pending');
    expect(events.refunded).not.toHaveBeenCalled();
    expect(events.completed).not.toHaveBeenCalled();
  });

  it('rejects a reversal whose amount differs from the prepared refund', async () => {
    const prepared = await preparedTotalRefund(sisp);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(
      totalReversal({ merchantRespPurchaseAmount: '1499' }),
    );

    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('treats a repeated reversal callback as a replay', async () => {
    const prepared = await preparedTotalRefund(sisp);
    const events = listenToSettlement(sisp);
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
