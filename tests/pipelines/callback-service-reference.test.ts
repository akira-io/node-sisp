import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { listenToSettlement } from '../helpers/reversal';
import {
  legacyServiceTransaction,
  sentPair,
  serviceCallback,
  serviceReferenceTypes,
  serviceTransaction,
  swappedPair,
} from '../helpers/service-reference';
import { createSideEffectSisp } from '../helpers/side-effect-sisp';
import { signedErrorCallback } from './callback-pipeline-harness';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSideEffectSisp(vi.fn());
});

afterEach(async () => {
  await sisp.destroy();
});

describe.each(
  serviceReferenceTypes,
)('stateful callback for transaction code $transactionCode', (type) => {
  it('fails a pending payment whose callback pays the swapped pair', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(serviceCallback(type, swappedPair));
    const stored = await sisp.models.transactions.findById(transaction.id);

    expect(outcome.verified).toBe(false);
    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(stored?.status).toBe('failed');
    expect(stored?.merchant_response).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(events.failed).toHaveBeenCalledTimes(1);
    expect(events.completed).not.toHaveBeenCalled();
  });

  it('compares a legacy row through the request it stored', async () => {
    const transaction = await legacyServiceTransaction(sisp, type.transactionCode);

    const outcome = await sisp.handleCallback(serviceCallback(type, swappedPair));

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('failed');
  });

  it('completes a legacy row whose stored request matches the echoed pair', async () => {
    const transaction = await legacyServiceTransaction(sisp, type.transactionCode);

    const outcome = await sisp.handleCallback(serviceCallback(type, sentPair));

    expect(outcome.verified).toBe(true);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('completed');
  });

  it('completes when the echoed pair differs only by leading zeros', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);

    const outcome = await sisp.handleCallback(
      serviceCallback(type, { entityCode: '101', referenceNumber: '12345' }),
    );

    expect(outcome.verified).toBe(true);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('completed');
  });

  it('rejects a success callback that leaves the echoed pair out', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);

    const outcome = await sisp.handleCallback(serviceCallback(type, {}));

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('failed');
  });

  it('rejects an echoed reference the payment never sent', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode, {});

    const outcome = await sisp.handleCallback(serviceCallback(type, swappedPair));

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('failed');
  });

  it('completes a payment sent without references when the callback echoes none', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode, {});

    const outcome = await sisp.handleCallback(serviceCallback(type, {}));

    expect(outcome.verified).toBe(true);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('completed');
  });

  it('leaves a completed payment and its attempts untouched', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);
    await sisp.handleCallback(serviceCallback(type, sentPair));
    const before = await sisp.models.transactions.findById(transaction.id);
    const attempts = await sisp.models.transactionAttempts.listByTransaction(transaction.id);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(serviceCallback(type, swappedPair));

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(await sisp.models.transactions.findById(transaction.id)).toEqual(before);
    expect(await sisp.models.transactionAttempts.listByTransaction(transaction.id)).toEqual(
      attempts,
    );
    expect(events.failed).not.toHaveBeenCalled();
  });

  it('leaves a refunded payment refunded', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);
    const refunded = await sisp.models.transactions.update(transaction.id, {
      status: 'refunded',
      refunded_at: '2026-06-13 09:00:00',
    });
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(serviceCallback(type, swappedPair));

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(await sisp.models.transactions.findById(transaction.id)).toEqual(refunded);
    expect(events.failed).not.toHaveBeenCalled();
  });

  it('fails an error callback with the gateway answer, as before', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);

    const outcome = await sisp.handleCallback(
      signedErrorCallback({ merchantRespEntityCode: swappedPair.entityCode }),
    );

    expect(outcome.verified).toBe(true);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('failed');
  });
});

describe('stateful callback for a purchase', () => {
  it('does not compare the echoed pair', async () => {
    const transaction = await serviceTransaction(sisp, '1');

    const outcome = await sisp.handleCallback(
      serviceCallback({ transactionCode: '1', messageType: '8' }, swappedPair),
    );

    expect(outcome.verified).toBe(true);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('completed');
  });
});
