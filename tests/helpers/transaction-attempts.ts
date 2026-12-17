import { expect } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import type { HttpRequestInfo } from '../../src/infrastructure/http/request-info';

export function baseConfig() {
  return {
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'app-key',
    database: { client: 'better-sqlite3' as const, connection: { filename: ':memory:' } },
    rateLimiting: { enabled: false },
  };
}

export function paymentRequest(body: Record<string, unknown> = {}): HttpRequestInfo {
  return {
    ip: '10.0.0.1',
    method: 'POST',
    path: '/sisp/payment',
    headers: { 'user-agent': 'vitest' },
    query: {},
    body: {
      amount: 1500,
      items: [{ product_name: 'Bilhete', quantity: 1, unit_price: 1500, total_price: 1500 }],
      ...body,
    },
  };
}

export function retryRequest(signedUrl: string): HttpRequestInfo {
  const url = new URL(signedUrl, 'http://localhost');

  return {
    ip: '10.0.0.1',
    method: 'POST',
    path: url.pathname,
    headers: { 'user-agent': 'vitest' },
    query: Object.fromEntries(url.searchParams),
    body: {},
  };
}

export async function createFailedTransaction(sisp: Sisp, transactionCode = '1') {
  const transaction = await sisp.models.transactions.create({
    merchantRef: 'R20260612100000',
    merchantSession: 'S20260612100000',
    amount: 1500,
    transactionCode,
    entityCode: '10010',
    referenceNumber: '123456789',
  });

  const attempt = await sisp.models.transactionAttempts.createFromTransaction(transaction);

  await sisp.models.transactionAttempts.update(attempt.id, {
    status: 'failed',
    gateway_transaction_id: 'TID-1',
    message_type: '6',
    response_code: '01',
    merchant_response: '00',
    fingerprint: 'fp',
    callback_received_at: new Date().toISOString(),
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

export async function retryFailedTransaction(sisp: Sisp, transactionCode = '1') {
  const transaction = await createFailedTransaction(sisp, transactionCode);
  const response = await sisp.handlers.handleRetryPayment(
    retryRequest(sisp.signedRetryUrl(transaction.id)),
  );

  expect(response.type).toBe('html');

  const updated = await sisp.models.transactions.findById(transaction.id);

  if (updated === null) {
    throw new Error('Retried transaction was not found.');
  }

  return updated;
}
