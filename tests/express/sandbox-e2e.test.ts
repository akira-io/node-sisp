import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { sispRoutes } from '../../src/presentation/express';
import { extractForm } from '../helpers/auto-submit-form';
import { requireKnex } from '../helpers/knex';
import { request } from '../helpers/request';

let sisp: Sisp;
let app: express.Express;

beforeEach(async () => {
  sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'app-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });

  app = express();
  app.use('/sisp', sispRoutes(sisp));
});

afterEach(async () => {
  await sisp.destroy();
});

async function sandboxCallbackForm(status?: string) {
  const paymentResponse = await request(app)
    .post('/sisp/payment')
    .type('form')
    .send({
      amount: '1500',
      customer_name: 'Kid',
      customer_email: 'kid@akira.cv',
      'items[0][product_name]': 'Plano Pro',
      'items[0][quantity]': '2',
      'items[0][unit_price]': '750',
      'items[0][total_price]': '1500',
    })
    .expect(200);

  expect(paymentResponse.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(paymentResponse.headers['x-frame-options']).toBe('DENY');

  const paymentForm = extractForm(paymentResponse.text);
  const [sandboxPath, sandboxQuery] = paymentForm.action.split('?');

  expect(sandboxPath).toBe('/sisp/sandbox');
  expect(sandboxQuery).toContain('FingerPrint=');
  expect(sandboxQuery).toContain('FingerPrintVersion=1');

  const sandboxResponse = await request(app)
    .post(paymentForm.action)
    .type('form')
    .send({ ...paymentForm.fields, status: status ?? 'success' })
    .expect(200);

  const callbackForm = extractForm(sandboxResponse.text);

  expect(callbackForm.action).toBe('/sisp/callback');

  return callbackForm;
}

async function runSandboxPayment(status?: string) {
  const callbackForm = await sandboxCallbackForm(status);

  const callbackResponse = await request(app)
    .post('/sisp/callback')
    .type('form')
    .send(callbackForm.fields)
    .expect(302);

  const location = callbackResponse.headers.location as string;

  expect(location).toMatch(/^\/sisp\/callback\?/);
  expect(location).toContain('transaction=');
  expect(location).toContain('signature=');
  expect(location).not.toContain('ref=');

  return request(app).get(location).expect(200);
}

describe('sandbox end-to-end payment flow', () => {
  it('completes a payment through payment, sandbox, and callback routes', async () => {
    const completed = vi.fn();
    sisp.on('payment:completed', completed);

    const result = await runSandboxPayment();

    expect(result.body.transaction.status).toBe('completed');
    expect(result.body.transaction.formatted_amount).toBe('1.500 ECV');
    expect(result.body.transaction.entity_code).toBeNull();
    expect(result.body.transaction.reference_number).toBeNull();
    expect(result.body.error).toBeNull();
    expect(result.body.invoice.status).toBe('paid');
    expect(completed).toHaveBeenCalledTimes(1);

    const transaction = completed.mock.calls[0]?.[0]?.transaction;
    const items = await sisp.models.transactionItems.listByTransaction(transaction.id);
    const logs = await sisp.models.transactionLogs.listByTransaction(transaction.id);

    expect(items).toHaveLength(1);
    expect(logs.some((entry) => entry.source === 'callback')).toBe(true);
  });

  it('marks a failed sandbox payment with structured error data', async () => {
    const failed = vi.fn();
    sisp.on('payment:failed', failed);

    const result = await runSandboxPayment('failed');

    expect(result.body.transaction.status).toBe('failed');
    const transaction = await sisp.models.transactions.findByRef(
      result.body.transaction.merchant_ref,
    );
    const attempt = await sisp.models.transactionAttempts.currentByTransaction(
      result.body.transaction.id,
    );

    expect(attempt?.failure_reason).toBeNull();
    expect(transaction?.merchant_response).not.toBe('callback_details_mismatch');
    expect(result.body.error.code).toBe('F');
    expect(result.body.error.description).toBe('FALHA NA AUTENTICACAO CLIENTE');
    expect(result.body.error.customerMessage).toBe('FALHA NA AUTENTICACAO CLIENTE');
    expect(result.body.allowRetry).toBe(true);
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid payment input with validation errors', async () => {
    const response = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send({ amount: '100' })
      .expect(422);

    expect(response.body.errors.items).toBeDefined();
  });

  it('redirects user cancellations to the configured redirect URL', async () => {
    const response = await request(app)
      .post('/sisp/callback')
      .type('form')
      .send({ UserCancelled: 'true' })
      .expect(302);

    expect(response.headers.location).toBe('/');
  });

  it('redirects duplicate callback notifications without reprocessing', async () => {
    const completed = vi.fn();
    sisp.on('payment:completed', completed);

    await runSandboxPayment();

    const transaction = completed.mock.calls[0]?.[0]?.transaction;

    const replay = await request(app)
      .post('/sisp/callback')
      .type('form')
      .send({
        merchantRespMerchantRef: transaction.merchant_ref,
        merchantRespMerchantSession: transaction.merchant_session,
        merchantRespPurchaseAmount: '1500',
        messageType: '8',
      })
      .expect(302);

    expect(replay.headers.location).toBe('/');
    expect(completed).toHaveBeenCalledTimes(1);
  });

  it('processes concurrent duplicate callback notifications once', async () => {
    const completed = vi.fn();
    sisp.on('payment:completed', completed);

    const callbackForm = await sandboxCallbackForm();
    const responses = await Promise.all([
      request(app).post('/sisp/callback').type('form').send(callbackForm.fields).expect(302),
      request(app).post('/sisp/callback').type('form').send(callbackForm.fields).expect(302),
    ]);
    const locations = responses.map((response) => response.headers.location as string);
    const transactions = await requireKnex(sisp)(sisp.config.tables.transactions);
    const attempts = await requireKnex(sisp)(sisp.config.tables.transactionAttempts);

    expect(
      locations.some(
        (location) => location.startsWith('/sisp/callback?') && location.includes('signature='),
      ),
    ).toBe(true);
    expect(locations.some((location) => location === '/')).toBe(true);
    expect(completed).toHaveBeenCalledTimes(1);
    expect(transactions).toHaveLength(1);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.gateway_transaction_id).not.toBeNull();
  });

  it('redirects the losing side of a raced duplicate callback instead of double-completing', async () => {
    const completed = vi.fn();
    sisp.on('payment:completed', completed);

    const callbackForm = await sandboxCallbackForm();
    const attempts = sisp.models.transactionAttempts;
    const original = attempts.findByRefAndSession.bind(attempts);
    let callCount = 0;

    attempts.findByRefAndSession = async (ref: string, session: string) => {
      callCount += 1;
      const isFirstCall = callCount === 1;
      const result = await original(ref, session);

      if (isFirstCall) {
        await new Promise((resolve) => setTimeout(resolve, 40));
      }

      return result;
    };

    const [first, second] = await Promise.all([
      request(app).post('/sisp/callback').type('form').send(callbackForm.fields).expect(302),
      request(app).post('/sisp/callback').type('form').send(callbackForm.fields).expect(302),
    ]);

    attempts.findByRefAndSession = original;

    const locations = [first.headers.location as string, second.headers.location as string];

    expect(
      locations.some(
        (location) => location.startsWith('/sisp/callback?') && location.includes('signature='),
      ),
    ).toBe(true);
    expect(locations.some((location) => location === '/')).toBe(true);
    expect(completed).toHaveBeenCalledTimes(1);
  });

  it('does not expose callback results by merchant reference alone', async () => {
    const completed = vi.fn();
    sisp.on('payment:completed', completed);

    await runSandboxPayment();

    const transaction = completed.mock.calls[0]?.[0]?.transaction;

    const response = await request(app)
      .get(`/sisp/callback?ref=${transaction.merchant_ref}`)
      .expect(302);

    expect(response.headers.location).toBe('/');
  });

  it('serves the SISP country catalog', async () => {
    const response = await request(app).get('/sisp/countries').expect(200);

    expect(response.body.cv).toEqual({
      alpha2: 'CV',
      numeric: '132',
      name: 'Cabo Verde',
      flag: 'https://flagcdn.com/cv.svg',
    });
  });

  it('hides the sandbox route outside sandbox mode', async () => {
    const production = await createSisp({
      posId: '90051',
      posAutCode: 'TEST_POS_AUT_CODE',
      url: 'https://gateway.vinti4.test/payment',
      database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    });

    const productionApp = express();
    productionApp.use('/sisp', sispRoutes(production));

    await request(productionApp).get('/sisp/sandbox').expect(404);
    await production.destroy();
  });
});
