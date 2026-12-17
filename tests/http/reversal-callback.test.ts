import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { callbackPayloadToFormFields } from '../../src/domain/value-objects/callback-payload';
import {
  callbackRequest,
  createSideEffectSisp,
  settledTransaction,
} from '../helpers/side-effect-sisp';
import { signedCallback } from '../pipelines/callback-pipeline-harness';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSideEffectSisp(vi.fn());
});

afterEach(async () => {
  await sisp.destroy();
});

async function preparedTotalRefund() {
  const transaction = await settledTransaction(sisp, 'R20260612100000', 'S20260612100000');
  await sisp.handlers.handleCallback(
    callbackRequest(callbackPayloadToFormFields(signedCallback())),
  );
  const completed = await sisp.models.transactions.findById(transaction.id);

  if (completed === null) throw new Error('transaction missing');

  return sisp.refund(completed).full().process();
}

function reversalRequest() {
  return callbackRequest(
    callbackPayloadToFormFields(
      signedCallback({ messageType: '10', transactionCode: '4', merchantResp: '' }),
    ),
  );
}

describe('HTTP total reversal callback', () => {
  it('reaches the pipeline although the payment already completed', async () => {
    const prepared = await preparedTotalRefund();
    const refunded = vi.fn();
    const completed = vi.fn();
    sisp.on('transaction:refunded', refunded);
    sisp.on('payment:completed', completed);

    const response = await sisp.handlers.handleCallback(reversalRequest());

    expect(response.type).toBe('redirect');
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('refunded');
    expect(refunded).toHaveBeenCalledTimes(1);
    expect(completed).not.toHaveBeenCalled();
  });

  it('redirects an unmatched reversal without touching the invoice', async () => {
    const transaction = await settledTransaction(sisp, 'R20260612100000', 'S20260612100000');
    await sisp.models.invoices.createForTransaction(transaction);
    await sisp.handlers.handleCallback(
      callbackRequest(callbackPayloadToFormFields(signedCallback())),
    );
    const updateInvoice = vi.spyOn(sisp.models.invoices, 'updateStatus');
    const rejected = vi.fn();
    sisp.on('callback:rejected', rejected);

    const response = await sisp.handlers.handleCallback(reversalRequest());

    expect(response).toEqual({ type: 'redirect', location: sisp.config.redirectUrl });
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('completed');
    expect(updateInvoice).not.toHaveBeenCalled();
    expect(rejected).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ reason: CallbackRejectionReasons.UnmatchedReversal }),
    );
  });

  it.each([
    [{ messageType: '?', transactionCode: '8' }, CallbackRejectionReasons.UnsupportedReversal],
    [{ messageType: '10', transactionCode: '8' }, CallbackRejectionReasons.UnsupportedReversal],
    [{ messageType: '10', transactionCode: '1' }, CallbackRejectionReasons.UnsupportedReversal],
    [
      { messageType: '10', transactionCode: '4', merchantRespPurchaseAmount: '1499' },
      CallbackRejectionReasons.DetailsMismatch,
    ],
  ])('redirects a rejected reversal %j without touching the invoice', async (fields, reason) => {
    const prepared = await preparedTotalRefund();
    await sisp.models.invoices.createForTransaction(prepared);
    const updateInvoice = vi.spyOn(sisp.models.invoices, 'updateStatus');
    const rejected = vi.fn();
    sisp.on('callback:rejected', rejected);

    const response = await sisp.handlers.handleCallback(
      callbackRequest(callbackPayloadToFormFields(signedCallback({ merchantResp: '', ...fields }))),
    );

    expect(response).toEqual({ type: 'redirect', location: sisp.config.redirectUrl });
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(updateInvoice).not.toHaveBeenCalled();
    expect(rejected).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason }));
  });

  it('answers a repeated reversal as a replay without refunding twice', async () => {
    await preparedTotalRefund();
    const refunded = vi.fn();
    const rejected = vi.fn();
    sisp.on('transaction:refunded', refunded);
    sisp.on('callback:rejected', rejected);
    await sisp.handlers.handleCallback(reversalRequest());

    const response = await sisp.handlers.handleCallback(reversalRequest());

    expect(response).toEqual({ type: 'redirect', location: sisp.config.redirectUrl });
    expect(refunded).toHaveBeenCalledTimes(1);
    expect(rejected).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ reason: CallbackRejectionReasons.Replayed }),
    );
  });
});
