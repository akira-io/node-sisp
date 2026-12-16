import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { callbackPayloadToFormFields } from '../../src/domain/value-objects/callback-payload';
import { requireKnex } from '../helpers/knex';
import {
  callbackRequest,
  createSideEffectSisp,
  settledTransaction,
} from '../helpers/side-effect-sisp';
import { tokenLifecycleCases } from '../helpers/token-lifecycle-cases';
import { signedCallback } from '../pipelines/callback-pipeline-harness';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSideEffectSisp(vi.fn());
});

afterEach(async () => {
  await sisp.destroy();
});

describe.each([
  'pending',
  'completed',
] as const)('HTTP token callbacks for a %s payment', (status) => {
  it.each(
    tokenLifecycleCases,
  )('rejects %j without changing the invoice or payment', async (fields) => {
    const transaction = await settledTransaction(sisp, 'R20260612100000', 'S20260612100000');
    await sisp.models.invoices.createForTransaction(transaction);
    if (status === 'completed') {
      await sisp.handlers.handleCallback(
        callbackRequest(callbackPayloadToFormFields(signedCallback())),
      );
    }
    const before = await sisp.models.transactions.findById(transaction.id);
    const attemptsBefore = await sisp.models.transactionAttempts.listByTransaction(transaction.id);
    const invoiceBefore = await sisp.models.invoices.findByTransaction(transaction.id);
    const logsBefore = await sisp.models.transactionLogs.listByTransaction(transaction.id);
    const db = requireKnex(sisp);
    const metadataBefore = await db(sisp.config.tables.requestMetadata).select('*');
    const updateInvoice = vi.spyOn(sisp.models.invoices, 'updateStatus');
    const paymentEvent = vi.fn();
    const rejected = vi.fn();
    sisp.on('payment:completed', paymentEvent);
    sisp.on('payment:failed', paymentEvent);
    sisp.on('payment:pending', paymentEvent);
    sisp.on('callback:verified', paymentEvent);
    sisp.on('transaction:reconciled', paymentEvent);
    sisp.on('callback:rejected', rejected);
    const payload = signedCallback(fields, 'transactionCode' in fields ? [] : ['transactionCode']);

    const response = await sisp.handlers.handleCallback(
      callbackRequest(callbackPayloadToFormFields(payload)),
    );

    expect(response).toEqual({ type: 'redirect', location: sisp.config.redirectUrl });
    expect(await sisp.models.transactions.findById(transaction.id)).toEqual(before);
    expect(await sisp.models.transactionAttempts.listByTransaction(transaction.id)).toEqual(
      attemptsBefore,
    );
    expect(await sisp.models.invoices.findByTransaction(transaction.id)).toEqual(invoiceBefore);
    expect(await sisp.models.transactionLogs.listByTransaction(transaction.id)).toEqual(logsBefore);
    expect(await db(sisp.config.tables.requestMetadata).select('*')).toEqual(metadataBefore);
    expect(updateInvoice).not.toHaveBeenCalled();
    expect(paymentEvent).not.toHaveBeenCalled();
    expect(rejected).toHaveBeenCalledExactlyOnceWith({
      payload,
      status: null,
      reason: CallbackRejectionReasons.UnsupportedTokenLifecycle,
    });
  });

  it.each(['A', 'C'])('authenticates %s even for an existing payment', async (messageType) => {
    const transaction = await settledTransaction(sisp, 'R20260612100000', 'S20260612100000');
    if (status === 'completed') {
      await sisp.handleCallback(signedCallback());
    }
    const before = await sisp.models.transactions.findById(transaction.id);
    const rejected = vi.fn();
    sisp.on('callback:rejected', rejected);

    await sisp.handlers.handleCallback(
      callbackRequest(
        callbackPayloadToFormFields({
          ...signedCallback({ messageType }, ['transactionCode']),
          fingerprint: 'forged',
        }),
      ),
    );

    expect(rejected).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        reason: CallbackRejectionReasons.InvalidFingerprint,
        status: null,
      }),
    );
    expect(await sisp.models.transactions.findById(transaction.id)).toEqual(before);
  });
});
