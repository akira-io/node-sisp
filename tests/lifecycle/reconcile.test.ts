import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { credentialsFromConfig } from '../../src/application/config';
import type { Sisp } from '../../src/application/sisp';
import { StaticCredentialsResolver } from '../../src/core/contracts/credentials-resolver';
import { SispError } from '../../src/domain/errors/exceptions';
import { TransactionStatusClient } from '../../src/infrastructure/drivers/transaction-status-client';
import {
  createPendingTransaction,
  createReconcilingSisp,
  createUnconfiguredSisp,
  fetchMock,
  gatewayResponds,
} from '../helpers/reconciliation';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createReconcilingSisp();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await sisp.destroy();
});

describe('queryTransactionStatus', () => {
  it('posts the merchant reference with HTTP Basic portal credentials', async () => {
    gatewayResponds({ result: true, transactionSuccess: true, transactionStatusDescription: 'OK' });

    const response = await sisp.queryTransactionStatus('R1');

    expect(response.result).toBe(true);
    expect(response.transactionSuccess).toBe(true);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('https://comerciante.vinti4.cv/pos/transaction-status');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe(
      `Basic ${Buffer.from('portal-id:portal-pass').toString('base64')}`,
    );
    expect(JSON.parse(init.body as string)).toEqual({
      posID: '90051',
      posAuthCode: 'TEST_POS_AUT_CODE',
      merchantRef: 'R1',
    });
  });

  it.each([
    { result: 'true', transactionSuccess: true },
    { result: true, transactionSuccess: 'false' },
    { result: true },
  ])('reports an unconfirmed result for ambiguous gateway flags: %o', async (body) => {
    gatewayResponds(body);

    expect(await sisp.queryTransactionStatus('R1')).toMatchObject({ result: false, raw: body });
  });

  it('retries retryable transport failures before returning the gateway response', async () => {
    fetchMock
      .mockRejectedValueOnce(Object.assign(new Error('timeout'), { name: 'TimeoutError' }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ result: true, transactionSuccess: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );

    const response = await sisp.queryTransactionStatus('R1');

    expect(response.result).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws HTTP failures as transport errors instead of pending responses', async () => {
    gatewayResponds({}, 500);

    await expect(sisp.queryTransactionStatus('R1')).rejects.toThrow(
      'SISP transaction status request failed with HTTP 500.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('requires portal credentials', async () => {
    const unconfigured = await createUnconfiguredSisp();

    await expect(unconfigured.queryTransactionStatus('R1')).rejects.toThrow(SispError);
    await unconfigured.destroy();
  });
});

describe('reconcileTransactionStatus', () => {
  it('completes a pending transaction when the gateway confirms success', async () => {
    const transaction = await createPendingTransaction(sisp);
    gatewayResponds({
      result: true,
      transactionSuccess: true,
      transactionStatusDescription: 'Paid',
    });

    const reconciled = await sisp.reconcileTransactionStatus(transaction);

    expect(reconciled.status).toBe('completed');
    expect(reconciled.merchant_response).toBe('Paid');
    expect(
      (reconciled.payload as Record<string, unknown>).transaction_status_response,
    ).toMatchObject({ result: true });

    const logs = await sisp.models.transactionLogs.listByTransaction(transaction.id);

    expect(logs.at(-1)?.source).toBe('reconciliation');
  });

  it('fails a pending transaction when the gateway reports an unsuccessful payment', async () => {
    const transaction = await createPendingTransaction(sisp);
    gatewayResponds({ result: true, transactionSuccess: false, msg: 'Declined' });

    const reconciled = await sisp.reconcileTransactionStatus(transaction);

    expect(reconciled.status).toBe('failed');
    expect(reconciled.merchant_response).toBe('Declined');
  });

  it('keeps the transaction untouched when result is false or transport fails', async () => {
    const transaction = await createPendingTransaction(sisp);
    gatewayResponds({ result: false });

    expect((await sisp.reconcileTransactionStatus(transaction)).status).toBe('pending');

    fetchMock.mockRejectedValue(new Error('network down'));

    expect((await sisp.reconcileTransactionStatus(transaction)).status).toBe('pending');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    { transactionSuccess: true, status: 'completed' },
    { transactionSuccess: false, status: 'failed' },
  ])('uses a custom driver’s typed outcome for $status without gateway flags in raw', async ({
    transactionSuccess,
    status,
  }) => {
    const transaction = await createPendingTransaction(sisp);
    const event = vi.fn();
    sisp.on('transaction:reconciled', event);
    sisp.manager.extend('sandbox', () => ({
      name: () => 'custom',
      paymentEndpoint: () => 'https://example.test/pay',
      queryTransactionStatus: async () => ({
        result: true,
        transactionSuccess,
        transactionStatusDescription: '',
        message: '',
        raw: {},
      }),
    }));

    expect(await sisp.reconcilePending()).toEqual({ skipped: false, checked: 1, reconciled: 1 });
    expect(event).toHaveBeenCalledExactlyOnceWith({
      transaction: expect.objectContaining({ id: transaction.id, status }),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ignores transactions that are not pending', async () => {
    const transaction = await createPendingTransaction(sisp);
    const completed = await sisp.models.transactions.update(transaction.id, {
      status: 'completed',
    });

    expect((await sisp.reconcileTransactionStatus(completed)).status).toBe('completed');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('TransactionStatusClient transport', () => {
  it('refuses to send portal credentials to a plain http status URL', async () => {
    const config = sisp.config;
    const client = new TransactionStatusClient(
      { ...config, transactionStatus: { ...config.transactionStatus, url: 'http://status.test' } },
      new StaticCredentialsResolver(credentialsFromConfig(config)),
    );

    await expect(client.query('R1')).rejects.toThrow(
      'SISP transaction status URL must be an absolute HTTPS URL.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
