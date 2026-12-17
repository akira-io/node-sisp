import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import { SettleTotalReversal } from '../../src/application/pipelines/callback/pipes/settle-total-reversal';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { callbackPayloadToFormFields } from '../../src/domain/value-objects/callback-payload';
import { requireKnex } from '../helpers/knex';
import {
  listenToSettlement,
  preparedTotalRefund,
  refundEntriesOf,
  reversalRef,
  reversalSession,
  totalReversal,
} from '../helpers/reversal';
import { callbackRequest, sideEffectConfig } from '../helpers/side-effect-sisp';
import { baseConfig, retryFailedTransaction } from '../helpers/transaction-attempts';
import { signedCallback } from './callback-pipeline-harness';

let sisp: Sisp;

afterEach(async () => {
  await sisp.destroy();
});

describe('total reversal guards', () => {
  it.each([
    { posID: '99999' },
    { currency: '840' },
  ])('rejects a reversal whose unsigned %j differs from the prepared request', async (fields) => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
    const prepared = await preparedTotalRefund(sisp);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal(fields));

    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('rejects a reversal for a transaction stored under another POS', async () => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
    const prepared = await preparedTotalRefund(sisp);
    await requireKnex(sisp)(sisp.config.tables.transactions)
      .where('id', prepared.id)
      .update({ pos_id: '99999' });
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal({}, ['posID']));

    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('rejects a reversal once the payment left completed', async () => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
    const prepared = await preparedTotalRefund(sisp);
    await sisp.models.transactions.update(prepared.id, { status: 'failed' });
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome.reason).toBe(CallbackRejectionReasons.UnmatchedReversal);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('failed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('rejects a reversal whose prepared entry is already confirmed', async () => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
    const prepared = await preparedTotalRefund(sisp);
    const [entry] = refundEntriesOf(prepared.payload);
    await sisp.models.transactions.update(prepared.id, {
      payload: {
        ...(prepared.payload as object),
        refunds: [{ ...entry, submissionStatus: 'confirmed' }],
      },
    });
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome.reason).toBe(CallbackRejectionReasons.UnmatchedReversal);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('fails closed when a customized pipeline drops SettleTotalReversal', async () => {
    sisp = await createSisp({
      ...sideEffectConfig(vi.fn()),
      pipelines: {
        callback: (defaults) => defaults.filter((pipe) => !(pipe instanceof SettleTotalReversal)),
      },
    });
    const prepared = await preparedTotalRefund(sisp);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome.reason).toBe(CallbackRejectionReasons.UnsupportedReversal);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(events.failed).not.toHaveBeenCalled();
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('keeps a refunded legacy row refunded against a re-cut payment callback', async () => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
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
    await sisp.refund(completed).full().process();
    await sisp.handleCallback(totalReversal());
    const events = listenToSettlement(sisp);
    const recut = signedCallback({ merchantRespCP: '0', merchantRespTid: '1TID-12345' });

    await sisp.handlers.handleCallback(callbackRequest(callbackPayloadToFormFields(recut)));
    await sisp.handleCallback(recut);

    expect((await sisp.models.transactions.findById(legacy.id))?.status).toBe('refunded');
    expect(events.completed).not.toHaveBeenCalled();
  });

  it('rejects a reversal whose prepared request names another POS', async () => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
    const prepared = await preparedTotalRefund(sisp);
    const [entry] = refundEntriesOf(prepared.payload);
    const request = { ...(entry?.request as object), posID: '99999' };
    await sisp.models.transactions.update(prepared.id, {
      payload: { ...(prepared.payload as object), refunds: [{ ...entry, request }] },
    });
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal({}, ['posID']));

    expect(prepared.pos_id).toBeNull();
    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('keeps a refunded payment refunded when an earlier attempt reports success late', async () => {
    sisp = await createSisp(baseConfig());
    const retried = await retryFailedTransaction(sisp);
    const current = await sisp.models.transactionAttempts.currentByTransaction(retried.id);
    if (current === null) throw new Error('attempt missing');
    const session = {
      merchantRespMerchantRef: current.merchant_ref,
      merchantRespMerchantSession: current.merchant_session,
    };
    await sisp.handleCallback(signedCallback(session));
    const completed = await sisp.models.transactions.findById(retried.id);
    if (completed === null) throw new Error('transaction missing');
    await sisp.refund(completed).full().process();
    await sisp.handleCallback(totalReversal(session));
    const events = listenToSettlement(sisp);
    const late = signedCallback({ merchantRespTid: 'TID-LATE' });

    await sisp.handlers.handleCallback(callbackRequest(callbackPayloadToFormFields(late)));

    const stored = await sisp.models.transactions.findById(retried.id);
    expect(stored?.status).toBe('refunded');
    expect(stored?.merchant_session).toBe(current.merchant_session);
    expect(events.completed).not.toHaveBeenCalled();
  });

  it('stops a re-cut payment callback for a refunded legacy row before the pipeline', async () => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
    const legacy = await sisp.models.transactions.create({
      merchantRef: reversalRef,
      merchantSession: reversalSession,
      amount: 1500,
      currency: '132',
      transactionCode: '1',
    });
    await sisp.models.transactions.update(legacy.id, {
      status: 'refunded',
      transaction_id: 'TID-12345',
      response_code: '01',
      message_type: '8',
    });
    const recut = signedCallback({ merchantRespCP: '0', merchantRespTid: '1TID-12345' });

    const response = await sisp.handlers.handleCallback(
      callbackRequest(callbackPayloadToFormFields(recut)),
    );

    expect(response).toEqual({ type: 'redirect', location: sisp.config.redirectUrl });
    expect(await sisp.models.transactionAttempts.listByTransaction(legacy.id)).toEqual([]);
  });
});
