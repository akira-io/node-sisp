import { describe, expect, it, vi } from 'vitest';
import { createStatelessSisp } from '../../src/application/create-stateless-sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { callbackPayloadToFormFields } from '../../src/domain/value-objects/callback-payload';
import { callbackRequest } from '../helpers/side-effect-sisp';
import { paymentCases, tokenLifecycleCases } from '../helpers/token-lifecycle-cases';
import { signedCallback } from '../pipelines/callback-pipeline-harness';
import { paymentRequestFixture } from './correlation-contract';
import { InMemoryPaymentCorrelationStore } from './in-memory-correlation-store';

const config = { posId: '90051', posAutCode: 'TEST_POS_AUT_CODE' };
const payment = paymentRequestFixture({
  posID: config.posId,
  merchantRef: 'R20260612100000',
  merchantSession: 'S20260612100000',
});

describe('stateless token lifecycle callbacks', () => {
  it.each(tokenLifecycleCases)('rejects %j without consuming the payment', async (fields) => {
    const store = new InMemoryPaymentCorrelationStore();
    await store.record(payment);
    const claim = vi.spyOn(store, 'claim');
    const markProcessed = vi.spyOn(store, 'markProcessed');
    const sisp = createStatelessSisp({ ...config, correlation: store });
    const verified = vi.fn();
    const rejected = vi.fn();
    sisp.on('callback:verified', verified);
    sisp.on('callback:rejected', rejected);
    const payload = signedCallback(fields, 'transactionCode' in fields ? [] : ['transactionCode']);

    const outcome = await sisp.handleCallback(payload);

    expect(outcome).toMatchObject({
      verified: false,
      status: null,
      reason: CallbackRejectionReasons.UnsupportedTokenLifecycle,
    });
    expect(claim).not.toHaveBeenCalled();
    expect(markProcessed).not.toHaveBeenCalled();
    expect(verified).not.toHaveBeenCalled();
    expect(rejected).toHaveBeenCalledExactlyOnceWith({
      payload,
      status: null,
      reason: CallbackRejectionReasons.UnsupportedTokenLifecycle,
    });

    expect(await sisp.handleCallback(signedCallback())).toMatchObject({
      verified: true,
      status: 'completed',
    });
    expect(store.processed).toHaveLength(1);
    expect(verified).toHaveBeenCalledOnce();
    expect(await sisp.handleCallback(payload)).toMatchObject({
      reason: CallbackRejectionReasons.UnsupportedTokenLifecycle,
    });
    expect(claim).toHaveBeenCalledTimes(1);
    expect(await sisp.handleCallback(signedCallback())).toMatchObject({
      reason: CallbackRejectionReasons.Replayed,
    });
  });

  it.each(tokenLifecycleCases)('rejects %j without an expected payment', async (fields) => {
    const sisp = createStatelessSisp(config);
    const payload = signedCallback(fields, 'transactionCode' in fields ? [] : ['transactionCode']);

    expect(await sisp.handleCallback(payload)).toMatchObject({
      verified: false,
      status: null,
      reason: CallbackRejectionReasons.UnsupportedTokenLifecycle,
    });
  });

  it.each([
    'A',
    'C',
  ])('rejects %s before invoking an expected payment resolver', async (messageType) => {
    const expectedPayment = vi.fn(() => ({ amount: 1500 }));
    const sisp = createStatelessSisp({ ...config, expectedPayment });
    const payload = signedCallback({ messageType }, ['transactionCode']);

    expect(await sisp.handleCallback(payload)).toMatchObject({
      reason: CallbackRejectionReasons.UnsupportedTokenLifecycle,
    });
    expect(await sisp.handleCallback(payload, { amount: 1500 })).toMatchObject({
      reason: CallbackRejectionReasons.UnsupportedTokenLifecycle,
    });
    expect(expectedPayment).not.toHaveBeenCalled();
  });

  it.each(['A', 'C'])('authenticates %s before rejecting its operation', async (messageType) => {
    const store = new InMemoryPaymentCorrelationStore();
    await store.record(payment);
    const claim = vi.spyOn(store, 'claim');
    const sisp = createStatelessSisp({ ...config, correlation: store });

    expect(
      await sisp.handleCallback({ ...signedCallback({ messageType }), fingerprint: 'forged' }),
    ).toMatchObject({
      verified: false,
      status: null,
      reason: CallbackRejectionReasons.InvalidFingerprint,
    });
    expect(claim).not.toHaveBeenCalled();
    expect(store.processed).toHaveLength(0);
  });

  it.each([
    'A',
    'C',
  ])('rejects %s through HTTP and leaves the record reusable', async (messageType) => {
    const store = new InMemoryPaymentCorrelationStore();
    await store.record(payment);
    const sisp = createStatelessSisp({ ...config, correlation: store });

    const response = await sisp.handlers.handleCallback(
      callbackRequest(
        callbackPayloadToFormFields(signedCallback({ messageType }, ['transactionCode'])),
      ),
    );

    expect(response).toMatchObject({
      type: 'json',
      data: { status: null, reason: CallbackRejectionReasons.UnsupportedTokenLifecycle },
    });
    expect(store.processed).toHaveLength(0);
    expect(await sisp.handleCallback(signedCallback())).toMatchObject({
      verified: true,
      status: 'completed',
    });
  });

  it.each(
    paymentCases,
  )('still verifies $messageType payments with merchantResp C', async (fields) => {
    const store = new InMemoryPaymentCorrelationStore();
    await store.record({ ...payment, transactionCode: fields.transactionCode });
    const sisp = createStatelessSisp({ ...config, correlation: store });

    expect(
      await sisp.handleCallback(signedCallback({ ...fields, merchantResp: 'C' })),
    ).toMatchObject({
      verified: true,
      status: 'completed',
      reason: null,
    });
    expect(store.processed).toHaveLength(1);
  });
});
