import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import {
  completedPayment,
  listenToSettlement,
  preparedTotalRefund,
  reversalRef,
  reversalSession,
  totalReversal,
} from '../helpers/reversal';
import { createSideEffectSisp, settledTransaction } from '../helpers/side-effect-sisp';
import { signedCallback } from './callback-pipeline-harness';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSideEffectSisp(vi.fn());
});

afterEach(async () => {
  await sisp.destroy();
});

describe('signed callback with mismatched unsigned details', () => {
  it('leaves a completed payment and its attempt untouched', async () => {
    const transaction = await completedPayment(sisp);
    const before = await sisp.models.transactions.findById(transaction.id);
    const attemptsBefore = await sisp.models.transactionAttempts.listByTransaction(transaction.id);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(signedCallback({ currency: '840' }));

    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect(await sisp.models.transactions.findById(transaction.id)).toEqual(before);
    expect(await sisp.models.transactionAttempts.listByTransaction(transaction.id)).toEqual(
      attemptsBefore,
    );
    expect(events.failed).not.toHaveBeenCalled();
  });

  it('leaves a refunded payment refunded', async () => {
    const prepared = await preparedTotalRefund(sisp);
    await sisp.handleCallback(totalReversal());
    const before = await sisp.models.transactions.findById(prepared.id);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(signedCallback({ currency: '840' }));

    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect(await sisp.models.transactions.findById(prepared.id)).toEqual(before);
    expect(events.failed).not.toHaveBeenCalled();
  });

  it('leaves a completed legacy row without an attempt untouched', async () => {
    const legacy = await sisp.models.transactions.create({
      merchantRef: reversalRef,
      merchantSession: reversalSession,
      amount: 1500,
      currency: '132',
      transactionCode: '1',
    });
    const completed = await sisp.models.transactions.update(legacy.id, {
      status: 'completed',
      transaction_id: 'TID-12345',
      response_code: '01',
      message_type: '8',
    });
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(signedCallback({ currency: '840' }));

    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect(await sisp.models.transactions.findById(legacy.id)).toEqual(completed);
    expect(events.failed).not.toHaveBeenCalled();
  });

  it('still fails a pending payment', async () => {
    const transaction = await settledTransaction(sisp, reversalRef, reversalSession);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(signedCallback({ currency: '840' }));

    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('failed');
    expect(events.failed).toHaveBeenCalledTimes(1);
  });
});
