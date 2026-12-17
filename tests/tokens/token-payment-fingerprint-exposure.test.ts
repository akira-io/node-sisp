import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src';
import type { PaymentPipe } from '../../src/core/contracts/pipes';
import type { HttpResult } from '../../src/infrastructure/http/results';
import { extractForm } from '../helpers/auto-submit-form';
import {
  createPaymentSisp,
  freezeCapeVerdeClock,
  merchantRequest,
  signedTokenPaymentCallback,
  tokenPayment,
} from '../helpers/stored-token-payment';
import { activeToken } from '../helpers/token-cancellation-callback';
import { type RecordedEvent, recordEvents } from '../helpers/token-enrollment-callback';

const RAW_TOKEN = '123456789';

const rawTokenPipe: PaymentPipe = {
  async handle(context, next) {
    Object.assign(context, { data: { ...context.data, token: RAW_TOKEN, transactionCode: '6' } });
    await next();
  },
};

let sisp: Sisp;
let events: RecordedEvent[];

afterEach(async () => {
  await sisp.destroy();
  vi.useRealTimers();
});

function paymentBody(overrides: Record<string, unknown> = {}) {
  return {
    amount: '25.50',
    customer_email: 'cliente@example.cv',
    items: [{ product_name: 'Plano', quantity: 1, unit_price: '25.50', total_price: '25.50' }],
    ...overrides,
  };
}

function formFields(result: HttpResult): Record<string, string> {
  if (result.type === 'html') {
    return extractForm(result.html).fields;
  }

  if (result.type === 'json') {
    return (result.data as { fields: Record<string, string> }).fields;
  }

  throw new Error(`Expected a payment form, got ${result.type}.`);
}

async function storedEvidence(transactionId: number): Promise<string> {
  return JSON.stringify([
    await sisp.models.transactions.findById(transactionId),
    await sisp.models.transactionAttempts.listByTransaction(transactionId),
    await sisp.models.transactionLogs.listByTransaction(transactionId),
    await sisp.storage.requestMetadata.listByTransaction(transactionId),
  ]);
}

describe('the request fingerprint of a stored token payment', () => {
  beforeEach(async () => {
    freezeCapeVerdeClock();
    ({ sisp } = await createPaymentSisp());
    events = recordEvents(sisp);
  });

  it('is kept out of every stored row, event and refund response', async () => {
    const id = await activeToken(sisp);
    const { transaction, paymentRequest } = await sisp.tokens.pay(
      tokenPayment(id, { request: merchantRequest() }),
    );

    await sisp.handlers.handleCallback(signedTokenPaymentCallback(paymentRequest));
    const refund = await sisp.handlers.handleRefund(
      { ...merchantRequest(), body: { amount: '10.00' } },
      transaction.id,
      () => true,
    );

    expect(paymentRequest.fingerprint).not.toBe('');
    expect(events.map(({ name }) => name)).toContain('payment:completed');
    expect(events.map(({ name }) => name)).toContain('transaction:refund-prepared');
    expect(await storedEvidence(transaction.id)).not.toContain(paymentRequest.fingerprint);
    expect(JSON.stringify(events)).not.toContain(paymentRequest.fingerprint);
    expect(JSON.stringify(refund)).not.toContain(paymentRequest.fingerprint);
  });
});

describe('the reversal request of a stored token payment', () => {
  beforeEach(async () => {
    freezeCapeVerdeClock();
    ({ sisp } = await createPaymentSisp());
    events = recordEvents(sisp);
  });

  it('keeps its own signature in the refund response and the refund event', async () => {
    const id = await activeToken(sisp);
    const { transaction, paymentRequest } = await sisp.tokens.pay(tokenPayment(id));
    await sisp.handlers.handleCallback(signedTokenPaymentCallback(paymentRequest));

    const refund = await sisp.handlers.handleRefund(
      { ...merchantRequest(), body: { amount: '10.00' } },
      transaction.id,
      () => true,
    );
    const prepared = events.find(({ name }) => name === 'transaction:refund-prepared');
    const outputs = [
      refund.type === 'json' ? (refund.data as { transaction: unknown }).transaction : null,
      (prepared?.event as { transaction: unknown } | undefined)?.transaction,
    ];

    for (const output of outputs) {
      const payload = (output as { payload: Record<string, unknown> }).payload;
      const [entry] = payload.refunds as Array<{ request: Record<string, unknown> }>;

      expect(payload).not.toHaveProperty('fingerprint');
      expect(entry?.request.fingerprint).toEqual(expect.any(String));
      expect(entry?.request.fingerprint).not.toBe('');
      expect(entry?.request).toHaveProperty('fingerprintversion');
    }
  });
});

describe('the request fingerprint of a payment signed with a raw token', () => {
  beforeEach(async () => {
    freezeCapeVerdeClock();
    ({ sisp } = await createPaymentSisp({
      pipelines: { payment: (defaults: PaymentPipe[]) => [rawTokenPipe, ...defaults] },
    }));
    events = recordEvents(sisp);
  });

  it('is kept out of the stored rows and the transaction events', async () => {
    const fields = formFields(
      await sisp.handlers.handlePayment({ ...merchantRequest(), body: paymentBody() }),
    );
    const transaction = await sisp.models.transactions.findByRef(fields.merchantRef ?? '');

    if (transaction === null) {
      throw new Error('Expected the raw token payment to be stored.');
    }

    await sisp.cancel(transaction, 'changed_mind');

    expect(fields).toMatchObject({ token: RAW_TOKEN, transactionCode: '6' });
    expect(fields.fingerprint).toBeTruthy();
    expect(transaction.payload).toMatchObject({ token: RAW_TOKEN });
    expect(await storedEvidence(transaction.id)).not.toContain(fields.fingerprint);
    expect(events.map(({ name }) => name)).toContain('transaction:cancelled');
    expect(JSON.stringify(events)).not.toContain(fields.fingerprint);
  });

  it('refuses to replay the intent of a raw token payment rather than sign it without a fingerprint', async () => {
    const intent = () =>
      sisp.handlers.handlePaymentIntent({
        ...merchantRequest(),
        path: '/sisp/payment/intent',
        body: paymentBody({ checkout_intent_id: 'ck_raw_token' }),
      });

    const first = await intent();
    const second = await intent();

    expect(formFields(first).fingerprint).toBeTruthy();
    expect(second).toMatchObject({ type: 'json', status: 409 });
  });
});

describe('the request fingerprint of a row stored before this rule', () => {
  beforeEach(async () => {
    ({ sisp } = await createPaymentSisp());
    events = recordEvents(sisp);
  });

  it.each([
    ['with the tokenized flag', true],
    ['with only a token in its payload', false],
  ])('is dropped from the transaction events of a row %s', async (_case, tokenized) => {
    const transaction = await sisp.models.transactions.create({
      merchantRef: 'RLEGACY0000001',
      merchantSession: 'SLEGACY0000001',
      amount: 1500,
      transactionCode: '6',
      tokenized,
      payload: { token: RAW_TOKEN, fingerprint: 'LEGACY-REQUEST-FINGERPRINT' },
    });

    await sisp.cancel(transaction, 'changed_mind');

    expect(JSON.stringify(events)).not.toContain('LEGACY-REQUEST-FINGERPRINT');
  });

  it('keeps the request fingerprint of a card payment in its events', async () => {
    const transaction = await sisp.models.transactions.create({
      merchantRef: 'RCARD000000001',
      merchantSession: 'SCARD000000001',
      amount: 1500,
      transactionCode: '1',
      payload: { token: '', fingerprint: 'CARD-REQUEST-FINGERPRINT' },
    });

    await sisp.cancel(transaction, 'changed_mind');

    expect(JSON.stringify(events)).toContain('CARD-REQUEST-FINGERPRINT');
  });
});
