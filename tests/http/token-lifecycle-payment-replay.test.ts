import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { UNSUPPORTED_TOKEN_LIFECYCLE_PAYMENT_MESSAGE } from '../../src/domain/enums/transaction-code';
import type { HttpRequestInfo } from '../../src/infrastructure/http/request-info';
import type { TransactionRecord } from '../../src/infrastructure/storage/knex/records';
import { sispRoutes } from '../../src/presentation/express';
import { requireKnex } from '../helpers/knex';
import { request } from '../helpers/request';

const unsupportedResponse = {
  type: 'json',
  status: 400,
  data: { message: UNSUPPORTED_TOKEN_LIFECYCLE_PAYMENT_MESSAGE },
};

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'app-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    rateLimiting: { enabled: false },
  });
});

afterEach(async () => {
  await sisp.destroy();
});

function paymentRequest(idempotencyKey: string): HttpRequestInfo {
  return {
    ip: '10.0.0.1',
    method: 'POST',
    path: '/sisp/payment',
    headers: { 'user-agent': 'vitest' },
    query: {},
    body: {
      amount: 1500,
      idempotency_key: idempotencyKey,
      items: [{ product_name: 'Bilhete', quantity: 1, unit_price: 1500, total_price: 1500 }],
    },
  };
}

async function storedLegacyRequest(
  idempotencyKey: string,
  transactionCode: string,
): Promise<TransactionRecord> {
  await sisp.handlers.handlePayment(paymentRequest(idempotencyKey));
  const [created] = await requireKnex(sisp)(sisp.config.tables.transactions);
  const transaction = await sisp.models.transactions.findById(Number(created.id));
  await requireKnex(sisp)(sisp.config.tables.transactions)
    .where('id', created.id)
    .update({ transaction_code: transactionCode });

  return sisp.models.transactions.update(Number(created.id), {
    payload: { ...(transaction?.payload as Record<string, unknown>), transactionCode },
  });
}

async function failedLegacyRequest(
  idempotencyKey: string,
  transactionCode: string,
): Promise<TransactionRecord> {
  const transaction = await storedLegacyRequest(idempotencyKey, transactionCode);

  return sisp.models.transactions.update(transaction.id, {
    status: 'failed',
    transaction_id: 'FAILED-GATEWAY-ID',
    message_type: '6',
  });
}

const paymentRoutes = [
  ['payment', (key: string) => sisp.handlers.handlePayment(paymentRequest(key))],
  ['payment intent', (key: string) => sisp.handlers.handlePaymentIntent(paymentRequest(key))],
] as const;

async function attemptCount(transactionId: number): Promise<number> {
  return (await sisp.models.transactionAttempts.listByTransaction(transactionId)).length;
}

describe.each(['5', '7'])('a stored token lifecycle request with code %s', (code) => {
  it.each(
    paymentRoutes,
  )('is not replayed while pending through the %s route', async (_route, send) => {
    const transaction = await storedLegacyRequest(`pending-${code}`, code);
    await requireKnex(sisp)(sisp.config.tables.transactionAttempts)
      .where('transaction_id', transaction.id)
      .delete();

    expect(await send(`pending-${code}`)).toEqual(unsupportedResponse);
    expect(await attemptCount(transaction.id)).toBe(0);
  });

  it.each(
    paymentRoutes,
  )('is not retried after failing through the %s route', async (_route, send) => {
    const transaction = await failedLegacyRequest(`failed-${code}`, code);

    expect(await send(`failed-${code}`)).toEqual(unsupportedResponse);
    expect(await attemptCount(transaction.id)).toBe(1);
    expect((await sisp.models.transactions.findById(transaction.id))?.status).toBe('failed');
  });

  it('is not retried through the signed retry route', async () => {
    const app = express();
    app.use('/sisp', sispRoutes(sisp));
    const transaction = await failedLegacyRequest(`retry-${code}`, code);

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(400);

    expect(response.body).toEqual({ message: UNSUPPORTED_TOKEN_LIFECYCLE_PAYMENT_MESSAGE });
    expect(await attemptCount(transaction.id)).toBe(1);
  });
});
