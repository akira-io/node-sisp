import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { sispRoutes } from '../../src/presentation/express';
import { UrlSigner } from '../../src/support/signed-url';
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

async function createFailedTransaction() {
  const transaction = await sisp.models.transactions.create({
    merchantRef: 'R20260612100000',
    merchantSession: 'S20260612100000',
    amount: 1500,
  });

  return sisp.models.transactions.update(transaction.id, {
    status: 'failed',
    transaction_id: 'TID-1',
    message_type: '6',
    merchant_response: '00',
    response_code: '01',
    fingerprint: 'fp',
  });
}

describe('retry payment', () => {
  it('sends the stored service reference on the retried form', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-SERVICE',
      merchantSession: 'S-SERVICE',
      amount: 1500,
      transactionCode: '2',
      entityCode: '10010',
      referenceNumber: '123456789',
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);

    expect(response.text).toContain("name='entityCode' value='10010'");
    expect(response.text).toContain("name='referenceNumber' value='123456789'");
  });

  it.each([
    { stored: 'with the tokenized flag', tokenized: true, token: 'service-token' },
    { stored: 'before the tokenized flag', tokenized: false, token: 'legacy-token' },
    { stored: 'for a card payment', tokenized: false, token: '' },
  ])('sends the token of a row stored $stored on the retried form', async ({
    tokenized,
    token,
  }) => {
    const created = await sisp.models.transactions.create({
      merchantRef: `R-TOKEN-${token}`,
      merchantSession: `S-TOKEN-${token}`,
      amount: 1500,
      transactionCode: token === '' ? '1' : '6',
      tokenized,
      payload: { token },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);
    const [retried] = await sisp.models.transactionAttempts.listByTransaction(transaction.id);

    expect(transaction.tokenized).toBe(tokenized);
    expect(response.text).toContain(`name='token' value='${token}'`);
    expect(retried?.payload).toMatchObject({ token });
  });

  it('recovers the service reference from the stored request of a row created before migration 0009', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-LEGACY',
      merchantSession: 'S-LEGACY',
      amount: 1500,
      transactionCode: '2',
      payload: { entityCode: '01001', referenceNumber: '000000123' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    expect(transaction.entity_code).toBeNull();

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);

    expect(response.text).toContain("name='entityCode' value='01001'");
    expect(response.text).toContain("name='referenceNumber' value='000000123'");
  });

  it('refuses to retry a service payment whose reference cannot be recovered', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-LOST',
      merchantSession: 'S-LOST',
      amount: 1500,
      transactionCode: '2',
      payload: { entityCode: '', referenceNumber: '' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(400);
    const untouched = await sisp.models.transactions.findById(transaction.id);
    const attempts = await sisp.models.transactionAttempts.listByTransaction(transaction.id);

    expect(response.body.message).toContain('Invalid fields: entityCode, referenceNumber.');
    expect(untouched?.status).toBe('failed');
    expect(attempts.filter((attempt) => attempt.attempt_number > 1)).toHaveLength(0);
  });

  it('prefers the stored columns over the stored request payload', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-BOTH',
      merchantSession: 'S-BOTH',
      amount: 1500,
      transactionCode: '2',
      entityCode: '10010',
      referenceNumber: '123456789',
      payload: { entityCode: '99999', referenceNumber: '999999999' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);

    expect(response.text).toContain("name='entityCode' value='10010'");
    expect(response.text).toContain("name='referenceNumber' value='123456789'");
  });

  it('answers 400 on the GET retry form when the service reference cannot be recovered', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-LOST-GET',
      merchantSession: 'S-LOST-GET',
      amount: 1500,
      transactionCode: '2',
      payload: { entityCode: '1234', referenceNumber: '' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).get(sisp.signedRetryUrl(transaction.id)).expect(400);

    expect(response.body.message).toContain('Invalid fields: entityCode, referenceNumber.');
  });

  it('resets the transaction to pending with a rotated session on POST', async () => {
    const transaction = await createFailedTransaction();

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);

    expect(response.text).toContain("name='merchantRef' value='R20260612100000'");

    const updated = await sisp.models.transactions.findById(transaction.id);

    expect(updated?.status).toBe('pending');
    expect(updated?.merchant_session).not.toBe('S20260612100000');
    expect(updated?.merchant_session).toMatch(/^S[0-9a-z]{14}$/);
    expect(updated?.transaction_id).toBeNull();
    expect(updated?.message_type).toBeNull();
    expect(updated?.merchant_response).toBeNull();
    expect(updated?.response_code).toBeNull();
    expect(updated?.fingerprint).toBeNull();

    const logs = await sisp.models.transactionLogs.listByTransaction(transaction.id);

    expect(logs.at(-1)?.source).toBe('retry');
  });

  it('renders the form without touching the transaction on GET and consumes the nonce', async () => {
    const transaction = await createFailedTransaction();
    const retryUrl = sisp.signedRetryUrl(transaction.id);

    const response = await request(app).get(retryUrl).expect(200);
    const untouched = await sisp.models.transactions.findById(transaction.id);

    expect(response.text).toContain("name='merchantSession' value='S20260612100000'");
    expect(untouched?.status).toBe('failed');
    expect(untouched?.merchant_session).toBe('S20260612100000');

    await request(app).get(retryUrl).expect(403);
  });

  it('accepts the gateway callback for a payment retried through the GET form', async () => {
    const transaction = await createFailedTransaction();
    const completed = vi.fn();
    sisp.on('payment:completed', completed);

    await request(app).get(sisp.signedRetryUrl(transaction.id)).expect(200);

    const payload = sisp.generateSandboxPayload({
      amount: 1500,
      merchantRef: 'R20260612100000',
      merchantSession: 'S20260612100000',
    });
    const outcome = await sisp.handleCallback(payload);

    expect(outcome.verified).toBe(true);
    expect(outcome.transaction.status).toBe('completed');
    expect(completed).toHaveBeenCalledTimes(1);
  });

  it('rejects unsigned and expired URLs', async () => {
    const transaction = await createFailedTransaction();

    await request(app).get(`/sisp/retry-payment?transaction=${transaction.id}`).expect(403);

    const expired = new UrlSigner('app-key').signAction(
      '/sisp/retry-payment',
      { transaction: transaction.id },
      new Date(Date.now() - 1000),
    );

    await request(app).get(expired).expect(403);
  });

  it('refuses to retry transactions that are not failed', async () => {
    const transaction = await sisp.models.transactions.create({
      merchantRef: 'R2',
      merchantSession: 'S2',
      amount: 100,
    });

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(400);

    expect(response.body.message).toContain('cannot be retried');
  });

  it('returns 404 for unknown transactions', async () => {
    await request(app).get(sisp.signedRetryUrl(999)).expect(404);
  });

  it('exposes the retry URL in the callback result for failed payments', async () => {
    const transaction = await createFailedTransaction();
    const resultUrl = new UrlSigner('app-key').sign(
      '/sisp/callback',
      { transaction: transaction.id },
      new Date(Date.now() + 60_000),
    );

    const response = await request(app).get(resultUrl).expect(200);

    expect(response.body.allowRetry).toBe(true);
    expect(response.body.retryUrl).toContain('/sisp/retry-payment?');
    expect(response.body.retryUrl).toContain('signature=');
    expect(response.body.transaction).not.toHaveProperty('merchant_session');
  });

  it('refuses result URLs without an expiry or past it', async () => {
    const transaction = await createFailedTransaction();
    const signer = new UrlSigner('app-key');

    const unexpiring = signer.sign('/sisp/callback', { transaction: transaction.id });
    const expired = signer.sign(
      '/sisp/callback',
      { transaction: transaction.id },
      new Date(Date.now() - 1000),
    );

    await request(app).get(unexpiring).expect(302);
    await request(app).get(expired).expect(302);
  });
});
