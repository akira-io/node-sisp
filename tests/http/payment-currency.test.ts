import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { generatePaymentFingerprint } from '../../src/infrastructure/fingerprints/payment-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import type { HttpRequestInfo } from '../../src/infrastructure/http/request-info';
import { sispRoutes } from '../../src/presentation/express';
import { extractForm } from '../helpers/auto-submit-form';
import { request } from '../helpers/request';

const POS_AUT_CODE = 'TEST_POS_AUT_CODE';
const POS_CURRENCY = '978';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSisp({
    posId: '90051',
    posAutCode: POS_AUT_CODE,
    currency: POS_CURRENCY,
    sandbox: true,
    appKey: 'app-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });
});

afterEach(() => sisp.destroy());

function paymentRequest(path: string, currency: string): HttpRequestInfo {
  return {
    ip: '127.0.0.1',
    method: 'POST',
    path,
    headers: {},
    query: {},
    body: {
      amount: '1500',
      currency,
      customer_email: 'cliente@example.cv',
      items: [{ product_name: 'Pro', quantity: '1', unit_price: '1500', total_price: '1500' }],
    },
  };
}

function posCurrencyFingerprint(fields: Record<string, unknown>): string {
  return generatePaymentFingerprint(computeToken(POS_AUT_CODE), {
    amount: Number(fields.amount),
    timeStamp: String(fields.timeStamp),
    merchantRef: String(fields.merchantRef),
    merchantSession: String(fields.merchantSession),
    posID: String(fields.posID),
    currency: POS_CURRENCY,
    transactionCode: String(fields.transactionCode),
  });
}

async function intentWithEmptyCurrency(): Promise<{
  fields: Record<string, unknown>;
  ref: string;
}> {
  const result = await sisp.handlers.handlePaymentIntent(
    paymentRequest('/sisp/payment/intent', ''),
  );

  return result.type === 'json'
    ? (result.data as { fields: Record<string, unknown>; ref: string })
    : { fields: {}, ref: '' };
}

describe('blank payment currency', () => {
  it('signs an empty currency on POST /payment as the point of sale currency', async () => {
    const result = await sisp.handlers.handlePayment(paymentRequest('/sisp/payment', ''));
    const { fields } = extractForm(result.type === 'html' ? result.html : '');

    expect(fields.currency).toBe(POS_CURRENCY);
    expect(fields.fingerprint).toBe(posCurrencyFingerprint(fields));
  });

  it('stores the point of sale currency for an empty currency on POST /payment/intent', async () => {
    const { fields, ref } = await intentWithEmptyCurrency();
    const transaction = await sisp.models.transactions.findByRef(ref);

    expect(fields.currency).toBe(POS_CURRENCY);
    expect(fields.fingerprint).toBe(posCurrencyFingerprint(fields));
    expect(transaction?.currency).toBe(POS_CURRENCY);
  });

  it.each([
    ['/sisp/payment', 'handlePayment'],
    ['/sisp/payment/intent', 'handlePaymentIntent'],
  ] as const)('refuses a whitespace currency on %s', async (path, handler) => {
    const result = await sisp.handlers[handler](paymentRequest(path, '   '));

    expect(result).toMatchObject({
      type: 'json',
      status: 422,
      data: { errors: { currency: ['The currency is not allowed.'] } },
    });
    expect(await sisp.models.transactions.list()).toHaveLength(0);
  });

  it('stores the point of sale currency when retrying a transaction saved with an empty currency', async () => {
    const saved = await sisp.models.transactions.create({
      merchantRef: 'R-EMPTY-CURRENCY',
      merchantSession: 'S-EMPTY-CURRENCY',
      amount: 1500,
      currency: '',
    });
    const failed = await sisp.models.transactions.update(saved.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });
    const app = express();
    app.use('/sisp', sispRoutes(sisp));

    const response = await request(app).post(sisp.signedRetryUrl(failed.id)).expect(200);
    const { fields } = extractForm(response.text);

    expect(failed.currency).toBe('');
    expect(fields.currency).toBe(POS_CURRENCY);
    expect(fields.fingerprint).toBe(posCurrencyFingerprint(fields));
    expect((await sisp.models.transactions.findById(failed.id))?.currency).toBe(POS_CURRENCY);
  });

  it('retries a payment requested with an empty currency in the point of sale currency', async () => {
    const { ref } = await intentWithEmptyCurrency();
    const created = await sisp.models.transactions.findByRef(ref);
    const failed = await sisp.models.transactions.update(created?.id as number, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });
    const app = express();
    app.use('/sisp', sispRoutes(sisp));

    const response = await request(app).post(sisp.signedRetryUrl(failed.id)).expect(200);
    const { fields } = extractForm(response.text);

    expect(fields.currency).toBe(POS_CURRENCY);
    expect(fields.fingerprint).toBe(posCurrencyFingerprint(fields));
  });
});
