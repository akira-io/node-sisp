import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { generatePaymentFingerprint } from '../../src/infrastructure/fingerprints/payment-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import {
  createPaymentSisp,
  freezeCapeVerdeClock,
  merchantRequest,
  tokenPayment,
} from '../helpers/stored-token-payment';
import { activeToken } from '../helpers/token-cancellation-callback';
import {
  ISSUED_TOKEN,
  TOKEN_POS_AUT_CODE,
  TOKEN_POS_ID,
} from '../helpers/token-enrollment-callback';

let sisp: Sisp;

beforeEach(async () => {
  freezeCapeVerdeClock();
  ({ sisp } = await createPaymentSisp());
});

afterEach(async () => {
  await sisp.destroy();
  vi.useRealTimers();
});

async function storedRecords(transactionId: number): Promise<unknown[]> {
  return [
    await sisp.models.transactions.findById(transactionId),
    await sisp.models.transactionAttempts.listByTransaction(transactionId),
    await sisp.storage.requestMetadata.listByTransaction(transactionId),
    await sisp.models.transactionLogs.listByTransaction(transactionId),
  ];
}

describe('sisp.tokens.pay', () => {
  it('signs a token purchase 6 with the stored token at the end of the fingerprint', async () => {
    const id = await activeToken(sisp);

    const { paymentRequest } = await sisp.tokens.pay(tokenPayment(id));

    expect(paymentRequest).toMatchObject({
      transactionCode: '6',
      token: ISSUED_TOKEN,
      amount: 25.5,
      posID: TOKEN_POS_ID,
      urlMerchantResponse: 'https://shop.test/sisp/callback',
    });
    expect(paymentRequest.fingerprint).toBe(
      generatePaymentFingerprint(computeToken(TOKEN_POS_AUT_CODE), {
        amount: 25.5,
        timeStamp: '2026-12-17 12:00:00',
        merchantRef: paymentRequest.merchantRef,
        merchantSession: paymentRequest.merchantSession,
        posID: TOKEN_POS_ID,
        currency: paymentRequest.currency,
        transactionCode: '6',
        token: ISSUED_TOKEN,
      }),
    );
  });

  it('records the transaction as tokenized and linked to the stored token', async () => {
    const id = await activeToken(sisp);

    const { transaction, paymentRequest } = await sisp.tokens.pay(tokenPayment(id));

    expect(transaction).toMatchObject({
      merchant_ref: paymentRequest.merchantRef,
      merchant_session: paymentRequest.merchantSession,
      transaction_code: '6',
      tokenized: true,
      token_id: id,
      status: 'pending',
      customer_email: 'cliente@example.cv',
    });
    expect(await sisp.models.transactions.findById(transaction.id)).toMatchObject({
      token_id: id,
      tokenized: true,
    });
    expect(await sisp.models.transactionItems.listByTransaction(transaction.id)).toMatchObject([
      { product_name: 'Assinatura', quantity: 1 },
    ]);
  });

  it('signs a service payment 2 with the stored token', async () => {
    const id = await activeToken(sisp);

    const { paymentRequest, transaction } = await sisp.tokens.pay(
      tokenPayment(id, {
        transactionCode: '2',
        entityCode: '10010',
        referenceNumber: '123456789',
      }),
    );

    expect(paymentRequest).toMatchObject({
      transactionCode: '2',
      token: ISSUED_TOKEN,
      entityCode: '10010',
      referenceNumber: '123456789',
    });
    expect(transaction).toMatchObject({ transaction_code: '2', tokenized: true, token_id: id });
  });

  it('signs a recharge 3 with the stored token', async () => {
    const id = await activeToken(sisp);

    const { paymentRequest, transaction } = await sisp.tokens.pay(
      tokenPayment(id, { transactionCode: '3' }),
    );

    expect(paymentRequest).toMatchObject({ transactionCode: '3', token: ISSUED_TOKEN });
    expect(transaction).toMatchObject({ transaction_code: '3', tokenized: true, token_id: id });
  });

  it('keeps the token out of the transaction, attempt, metadata and log payloads', async () => {
    const id = await activeToken(sisp);

    const { transaction } = await sisp.tokens.pay(tokenPayment(id, { request: merchantRequest() }));
    const [stored, attempts, metadata] = await storedRecords(transaction.id);

    expect(transaction.payload).not.toHaveProperty('token');
    expect(stored).toMatchObject({ payload: { transactionCode: '6' } });
    expect(attempts).toMatchObject([{ payload: { transactionCode: '6' } }]);
    expect(metadata).toHaveLength(1);
    expect(JSON.stringify(await storedRecords(transaction.id))).not.toContain(ISSUED_TOKEN);
    expect(JSON.stringify(transaction)).not.toContain(ISSUED_TOKEN);
  });

  it('keeps the token out of the payloads of a payment the merchant started', async () => {
    const id = await activeToken(sisp);

    const { transaction } = await sisp.tokens.pay(tokenPayment(id));

    expect(await sisp.storage.requestMetadata.listByTransaction(transaction.id)).toEqual([]);
    expect(JSON.stringify(await storedRecords(transaction.id))).not.toContain(ISSUED_TOKEN);
  });

  it('applies the payment pipeline customizers of the integrator', async () => {
    const seen: string[] = [];
    const customized = await createPaymentSisp({
      pipelines: {
        payment: (defaults: unknown[]) => [
          ...defaults,
          {
            handle: async (
              context: { data: { transactionCode: string } },
              next: () => Promise<void>,
            ) => {
              seen.push(context.data.transactionCode);
              await next();
            },
          },
        ],
      },
    });
    const id = await activeToken(customized.sisp);

    await customized.sisp.tokens.pay(tokenPayment(id));
    await customized.sisp.destroy();

    expect(seen).toEqual(['6']);
  });
});
