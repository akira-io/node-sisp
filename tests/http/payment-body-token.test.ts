import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import type { HttpRequestInfo } from '../../src/infrastructure/http/request-info';
import { validatePaymentInput } from '../../src/infrastructure/http/validate-payment-input';
import { build } from '../stateless/handlers-harness';
import { InMemoryPaymentCorrelationStore } from '../stateless/in-memory-correlation-store';

const validBody = {
  amount: 1500,
  items: [{ product_name: 'Plano Pro', quantity: 2, unit_price: 750, total_price: 1500 }],
};

const TOKEN_MESSAGE = 'The token field cannot be supplied by payment requests.';
const TOKEN_ID_MESSAGE = 'The tokenId field cannot be supplied by payment requests.';

function paymentRequest(path: string, body: Record<string, unknown>): HttpRequestInfo {
  return {
    ip: '10.0.0.1',
    method: 'POST',
    path,
    headers: { 'user-agent': 'vitest' },
    query: {},
    body,
  };
}

describe('validatePaymentInput with a token in the body', () => {
  it.each(['123456789', '', null])('rejects a token field holding %j', (token) => {
    const result = validatePaymentInput({ ...validBody, token });

    expect(result.valid).toBe(false);
    expect(result.errors).toEqual({ token: [TOKEN_MESSAGE] });
  });

  it.each([7, '7', ''])('rejects a tokenId field holding %j', (tokenId) => {
    const result = validatePaymentInput({ ...validBody, tokenId });

    expect(result.valid).toBe(false);
    expect(result.errors).toEqual({ tokenId: [TOKEN_ID_MESSAGE] });
  });

  it('still accepts a body without either field', () => {
    expect(validatePaymentInput(validBody)).toEqual({ valid: true, errors: {} });
  });
});

describe('payment routes with a token in the body', () => {
  let sisp: Sisp;

  beforeEach(async () => {
    sisp = await createSisp({
      posId: '90051',
      posAutCode: 'TEST_POS_AUT_CODE',
      sandbox: true,
      appKey: 'app-key',
      database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    });
  });

  afterEach(async () => {
    await sisp.destroy();
  });

  it.each([
    ['token', '123456789', TOKEN_MESSAGE],
    ['tokenId', 1, TOKEN_ID_MESSAGE],
  ])('refuses %s on POST /payment without creating a transaction', async (field, value, message) => {
    const result = await sisp.handlers.handlePayment(
      paymentRequest('/sisp/payment', { ...validBody, [field]: value }),
    );

    expect(result).toEqual({
      type: 'json',
      status: 422,
      data: { message: 'The given data was invalid.', errors: { [field]: [message] } },
    });
    expect(await sisp.models.transactions.list()).toEqual([]);
  });

  it.each([
    ['token', '123456789', TOKEN_MESSAGE],
    ['tokenId', 1, TOKEN_ID_MESSAGE],
  ])('refuses %s on POST /payment/intent without creating a transaction', async (field, value, message) => {
    const result = await sisp.handlers.handlePaymentIntent(
      paymentRequest('/sisp/payment/intent', { ...validBody, [field]: value }),
    );

    expect(result).toEqual({
      type: 'json',
      status: 422,
      data: { message: 'The given data was invalid.', errors: { [field]: [message] } },
    });
    expect(await sisp.models.transactions.list()).toEqual([]);
  });
});

describe('stateless payment routes with a token in the body', () => {
  it.each([
    ['token', '/sisp/payment', '123456789', TOKEN_MESSAGE],
    ['tokenId', '/sisp/payment', 1, TOKEN_ID_MESSAGE],
    ['token', '/sisp/payment/intent', '123456789', TOKEN_MESSAGE],
    ['tokenId', '/sisp/payment/intent', 1, TOKEN_ID_MESSAGE],
  ])('refuses %s on POST %s without recording a payment', async (field, path, value, message) => {
    const correlation = new InMemoryPaymentCorrelationStore();
    const { handlers } = build(correlation);
    const request = paymentRequest(path, { ...validBody, [field]: value });

    const result =
      path === '/sisp/payment'
        ? await handlers.handlePayment(request)
        : await handlers.handlePaymentIntent(request);

    expect(result).toEqual({
      type: 'json',
      status: 422,
      data: { message: 'The given data was invalid.', errors: { [field]: [message] } },
    });
    expect(correlation.recorded).toEqual([]);
  });
});
