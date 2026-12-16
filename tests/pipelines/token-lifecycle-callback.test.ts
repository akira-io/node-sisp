import { describe, expect, it, vi } from 'vitest';
import { CallbackContext } from '../../src/application/pipelines/callback/callback-context';
import { StatefulCallbackVerifier } from '../../src/application/verifiers/stateful-callback-verifier';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { paymentCases, tokenLifecycleCases } from '../helpers/token-lifecycle-cases';
import {
  createPendingTransaction,
  signedCallback,
  useCallbackPipeline,
} from './callback-pipeline-harness';

const h = useCallbackPipeline();

describe('token lifecycle callbacks', () => {
  describe.each(['pending', 'completed'] as const)('with a %s payment', (status) => {
    it.each(tokenLifecycleCases)('rejects %j without changing payment records', async (fields) => {
      const transaction = await createPendingTransaction(h);
      if (status === 'completed') {
        await h.pipeline.run(new CallbackContext(signedCallback()));
      }
      const before = await h.transactions.findById(transaction.id);
      const attemptsBefore = await h.attempts.listByTransaction(transaction.id);
      const logsBefore = await h.logs.listByTransaction(transaction.id);
      const paymentEvent = vi.fn();
      const verified = vi.fn();
      const rejected = vi.fn();
      h.events.on('payment:completed', paymentEvent);
      h.events.on('payment:failed', paymentEvent);
      h.events.on('payment:pending', paymentEvent);
      h.events.on('callback:verified', verified);
      h.events.on('callback:rejected', rejected);
      const verifier = new StatefulCallbackVerifier(h.pipeline, h.events);
      const payload = signedCallback(
        fields,
        'transactionCode' in fields ? [] : ['transactionCode'],
      );

      const outcome = await verifier.verify(payload);

      expect(outcome).toMatchObject({
        verified: false,
        status: null,
        reason: CallbackRejectionReasons.UnsupportedTokenLifecycle,
        replay: false,
      });
      expect(await h.transactions.findById(transaction.id)).toEqual(before);
      expect(await h.attempts.listByTransaction(transaction.id)).toEqual(attemptsBefore);
      expect(await h.logs.listByTransaction(transaction.id)).toEqual(logsBefore);
      expect(paymentEvent).not.toHaveBeenCalled();
      expect(verified).not.toHaveBeenCalled();
      expect(rejected).toHaveBeenCalledExactlyOnceWith({
        payload,
        status: null,
        reason: CallbackRejectionReasons.UnsupportedTokenLifecycle,
      });
    });
  });

  it.each(['A', 'C'])('authenticates %s before rejecting its operation', async (messageType) => {
    const transaction = await createPendingTransaction(h);
    const context = await h.pipeline.run(
      new CallbackContext({ ...signedCallback({ messageType }), fingerprint: 'forged' }),
    );

    expect(context.failureReason).toBe(CallbackRejectionReasons.InvalidFingerprint);
    expect(context.transactionStatusPropagated).toBe(false);
    expect((await h.transactions.findById(transaction.id))?.status).toBe('pending');
  });

  it.each(
    paymentCases,
  )('still completes $messageType payments with merchantResp C', async (fields) => {
    const transaction = await h.transactions.create({
      merchantRef: 'R20260612100000',
      merchantSession: 'S20260612100000',
      amount: '1500',
      currency: '132',
      transactionCode: fields.transactionCode as string,
    });
    await h.attempts.createFromTransaction(transaction);
    const completed = vi.fn();
    h.events.on('payment:completed', completed);

    const context = await h.pipeline.run(
      new CallbackContext(signedCallback({ ...fields, merchantResp: 'C' })),
    );

    expect(context.failed()).toBe(false);
    expect(context.requireTransaction().status).toBe('completed');
    expect(context.requireAttempt().status).toBe('completed');
    expect(completed).toHaveBeenCalledOnce();
  });
});
