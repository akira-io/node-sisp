import { describe, expect, it, vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TransactionStatus } from '../../src/domain/enums/transaction-status';
import { callbackPayloadFrom } from '../../src/domain/value-objects/callback-payload';
import { generateCallbackFingerprint } from '../../src/infrastructure/fingerprints/callback-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import type { HttpRequestInfo } from '../../src/infrastructure/http/request-info';
import { extractForm } from '../helpers/auto-submit-form';
import { requireKnex } from '../helpers/knex';

async function statefulSisp(transactionCode = '1'): Promise<Sisp> {
  return createSisp({
    posId: '90000045',
    posAutCode: 'code',
    transactionCode,
    sandbox: true,
    appKey: 'app-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' }, autoMigrate: true },
  });
}

function paymentRequestInfo(): HttpRequestInfo {
  return {
    ip: '127.0.0.1',
    method: 'POST',
    path: '/sisp/payment',
    headers: {},
    query: {},
    body: {
      amount: '1500',
      entityCode: '10010',
      referenceNumber: '123456789',
      items: [{ product_name: 'Bilhete', quantity: 1, unit_price: 1500, total_price: 1500 }],
    },
  };
}

async function submitPayment(
  sisp: Sisp,
): Promise<{ merchantRef: string; merchantSession: string }> {
  const result = await sisp.handlers.handlePayment(paymentRequestInfo());

  if (result.type !== 'html') {
    throw new Error(`Expected an auto-submit form, got ${result.type}.`);
  }

  const { fields } = extractForm(result.html);
  const merchantRef = fields.merchantRef;
  const merchantSession = fields.merchantSession;

  if (merchantRef === undefined || merchantSession === undefined) {
    throw new Error('Payment form did not include merchantRef/merchantSession.');
  }

  return { merchantRef, merchantSession };
}

describe('stateful handleCallback', () => {
  it('returns the transaction alongside the verdict', async () => {
    const sisp = await statefulSisp();
    const { merchantRef, merchantSession } = await submitPayment(sisp);

    const payload = sisp.generateSandboxPayload({ amount: 1500, merchantRef, merchantSession });
    const outcome = await sisp.handleCallback(payload);

    expect(outcome.verified).toBe(true);
    expect(outcome.reason).toBeNull();
    expect(outcome.transaction.merchant_ref).toBe(merchantRef);

    await sisp.destroy();
  });

  it.each(['P', 'M'])('retains the signed provider receipt for callback type %s', async (type) => {
    const code = type === 'P' ? '2' : '3';
    const sisp = await statefulSisp(code);
    try {
      const { merchantRef, merchantSession } = await submitPayment(sisp);
      const transaction = await sisp.models.transactions.findByRef(merchantRef);
      if (!transaction) throw new Error('Payment transaction not found.');
      await sisp.models.transactions.update(transaction.id, {
        payload: { existing: 'kept' },
      });
      const draft = callbackPayloadFrom({
        merchantRespMerchantRef: merchantRef,
        merchantRespMerchantSession: merchantSession,
        merchantRespPurchaseAmount: '1500',
        merchantRespTid: 'TID-1',
        messageType: type,
        transactionCode: code,
        merchantResp: 'C',
        merchantRespTimeStamp: '2026-06-12 10:00:05',
        merchantRespEntityCode: '10010',
        merchantRespReferenceNumber: '123456789',
        merchantRespClientReceipt: 'Synthetic provider receipt',
      });
      const outcome = await sisp.handleCallback({
        ...draft,
        fingerprint: generateCallbackFingerprint(computeToken('code'), draft),
      });

      expect(outcome.verified).toBe(true);
      expect((await sisp.models.transactions.findById(transaction.id))?.payload).toEqual({
        existing: 'kept',
        client_receipt: 'Synthetic provider receipt',
      });
      const stored = await requireKnex(sisp)(sisp.config.tables.transactions)
        .where({ id: transaction.id })
        .first('payload');
      expect(stored?.payload).not.toContain('Synthetic provider receipt');
    } finally {
      await sisp.destroy();
    }
  });

  it('emits callback:verified in stateful mode too', async () => {
    const sisp = await statefulSisp();
    const listener = vi.fn();

    sisp.on('callback:verified', listener);

    const { merchantRef, merchantSession } = await submitPayment(sisp);

    await sisp.handleCallback(
      sisp.generateSandboxPayload({ amount: 1500, merchantRef, merchantSession }),
    );

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]?.[0].reason).toBeNull();

    await sisp.destroy();
  });

  it('verifies but reports a failed status for an authentic decline', async () => {
    const sisp = await statefulSisp();
    const { merchantRef, merchantSession } = await submitPayment(sisp);

    const payload = sisp.generateSandboxPayload(
      { amount: 1500, merchantRef, merchantSession },
      'failed',
    );
    const outcome = await sisp.handleCallback(payload);

    expect(outcome.verified).toBe(true);
    expect(outcome.reason).toBeNull();
    expect(outcome.status).toBe(TransactionStatus.Failed);

    await sisp.destroy();
  });

  it('reports a rejected verdict with a known reason', async () => {
    const sisp = await statefulSisp();
    const { merchantRef, merchantSession } = await submitPayment(sisp);

    const payload = sisp.generateSandboxPayload({ amount: 9999, merchantRef, merchantSession });
    const outcome = await sisp.handleCallback(payload);

    expect(outcome.verified).toBe(false);
    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect(outcome.status).toBeNull();

    await sisp.destroy();
  });

  it('carries no status on a forged purchase callback that asked to read as completed', async () => {
    const sisp = await statefulSisp();
    const rejected = vi.fn();

    sisp.on('callback:rejected', rejected);

    const { merchantRef, merchantSession } = await submitPayment(sisp);

    const payload = callbackPayloadFrom({
      merchantRespMerchantRef: merchantRef,
      merchantRespMerchantSession: merchantSession,
      merchantRespPurchaseAmount: 1500,
      messageType: '8',
      resultFingerPrint: 'forged',
    });
    const outcome = await sisp.handleCallback(payload);

    expect(outcome.verified).toBe(false);
    expect(outcome.reason).toBe(CallbackRejectionReasons.InvalidFingerprint);
    expect(outcome.status).toBeNull();
    expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ status: null }));

    await sisp.destroy();
  });

  it('carries no status when the same authentic callback is replayed', async () => {
    const sisp = await statefulSisp();
    const { merchantRef, merchantSession } = await submitPayment(sisp);
    const payload = sisp.generateSandboxPayload({ amount: 1500, merchantRef, merchantSession });

    await sisp.handleCallback(payload);
    const replayed = await sisp.handleCallback(payload);

    expect(replayed.verified).toBe(false);
    expect(replayed.reason).toBe(CallbackRejectionReasons.Replayed);
    expect(replayed.status).toBeNull();
    expect(replayed.transaction.status).toBe(TransactionStatus.Completed);

    await sisp.destroy();
  });

  it('no longer exposes handlePaymentCallback', async () => {
    const sisp = await statefulSisp();

    expect('handlePaymentCallback' in sisp).toBe(false);

    await sisp.destroy();
  });

  it('reports correlationConfigured true so statelessSispRoutes mounts POST /payment for a stateful Sisp', async () => {
    const sisp = await statefulSisp();

    expect(sisp.correlationConfigured).toBe(true);

    await sisp.destroy();
  });
});
