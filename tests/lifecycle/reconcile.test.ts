import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { credentialsFromConfig } from '../../src/application/config';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { StaticCredentialsResolver } from '../../src/core/contracts/credentials-resolver';
import { SispError } from '../../src/domain/errors/exceptions';
import { TransactionStatusClient } from '../../src/infrastructure/drivers/transaction-status-client';
import { requireKnex } from '../helpers/knex';

const fetchMock = vi.fn();

function gatewayResponds(body: Record<string, unknown>, status = 200) {
  fetchMock.mockImplementation(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  );
}

let sisp: Sisp;

beforeEach(async () => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();

  sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'app-key',
    transactionStatus: {
      portalId: 'portal-id',
      portalPassword: 'portal-pass',
      retryDelayMs: 0,
      reconciliationEnabled: true,
      reconcileAfterMinutes: 5,
    },
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await sisp.destroy();
});

async function createPendingTransaction(merchantRef = 'R20260612100000', ageMinutes = 10) {
  const transaction = await sisp.models.transactions.create({
    merchantRef,
    merchantSession: `S-${merchantRef}`,
    amount: 1500,
  });

  const db = requireKnex(sisp);

  await db(sisp.config.tables.transactions)
    .where('id', transaction.id)
    .update({ created_at: new Date(Date.now() - ageMinutes * 60_000).toISOString() });

  return (await sisp.models.transactions.findById(transaction.id)) as NonNullable<
    Awaited<ReturnType<typeof sisp.models.transactions.findById>>
  >;
}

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
    const unconfigured = await createSisp({
      posId: '90051',
      posAutCode: 'TEST_POS_AUT_CODE',
      sandbox: true,
      database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    });

    await expect(unconfigured.queryTransactionStatus('R1')).rejects.toThrow(SispError);
    await unconfigured.destroy();
  });
});

describe('reconcileTransactionStatus', () => {
  it('completes a pending transaction when the gateway confirms success', async () => {
    const transaction = await createPendingTransaction();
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
    const transaction = await createPendingTransaction();
    gatewayResponds({ result: true, transactionSuccess: false, msg: 'Declined' });

    const reconciled = await sisp.reconcileTransactionStatus(transaction);

    expect(reconciled.status).toBe('failed');
    expect(reconciled.merchant_response).toBe('Declined');
  });

  it('keeps the transaction untouched when result is false or transport fails', async () => {
    const transaction = await createPendingTransaction();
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
    const transaction = await createPendingTransaction();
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
    const transaction = await createPendingTransaction();
    const completed = await sisp.models.transactions.update(transaction.id, {
      status: 'completed',
    });

    expect((await sisp.reconcileTransactionStatus(completed)).status).toBe('completed');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('reconcilePending', () => {
  it('reconciles old pending transactions up to the limit', async () => {
    await createPendingTransaction('R1', 10);
    await createPendingTransaction('R2', 20);
    await createPendingTransaction('R3', 1);
    gatewayResponds({ result: true, transactionSuccess: true });

    const result = await sisp.reconcilePending({ limit: 1 });

    expect(result).toEqual({ skipped: false, checked: 1, reconciled: 1 });

    const oldest = await sisp.models.transactions.findByRef('R2');

    expect(oldest?.status).toBe('completed');
    expect((await sisp.models.transactions.findByRef('R1'))?.status).toBe('pending');
  });

  it('reconciles a pending transaction with an unknown callback code, but skips recent rows', async () => {
    const withMessage = await createPendingTransaction('R4', 30);
    await sisp.models.transactions.update(withMessage.id, { message_type: 'Z' });
    await createPendingTransaction('R5', 1);
    gatewayResponds({ result: false });

    expect(await sisp.reconcilePending()).toEqual({ skipped: false, checked: 1, reconciled: 0 });
    expect(await sisp.models.transactions.findByRef('R4')).toMatchObject({
      status: 'pending',
      message_type: 'Z',
    });

    gatewayResponds({ result: true, transactionSuccess: true });
    expect(await sisp.reconcilePending()).toEqual({ skipped: false, checked: 1, reconciled: 1 });
    expect(await sisp.models.transactions.findByRef('R4')).toMatchObject({
      status: 'completed',
      message_type: 'Z',
    });
    expect(await sisp.models.transactions.findByRef('R5')).toMatchObject({ status: 'pending' });
  });

  it('does not count a transaction finalized elsewhere during the lookup', async () => {
    const transaction = await createPendingTransaction();
    const event = vi.fn();
    sisp.on('transaction:reconciled', event);
    fetchMock.mockImplementationOnce(async () => {
      await sisp.models.transactions.update(transaction.id, { status: 'completed' });
      return new Response(JSON.stringify({ result: true, transactionSuccess: false }));
    });

    expect(await sisp.reconcilePending()).toEqual({ skipped: false, checked: 1, reconciled: 0 });
    expect(await sisp.models.transactions.findById(transaction.id)).toMatchObject({
      status: 'completed',
    });
    expect(event).not.toHaveBeenCalled();
  });

  it('skips entirely when reconciliation is disabled and not forced', async () => {
    const disabled = await createSisp({
      posId: '90051',
      posAutCode: 'TEST_POS_AUT_CODE',
      sandbox: true,
      database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    });

    expect(await disabled.reconcilePending()).toEqual({
      skipped: true,
      checked: 0,
      reconciled: 0,
    });
    await disabled.destroy();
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

describe('transaction:reconciled', () => {
  it('emits a reconciled result after saving the transaction and invoice', async () => {
    const transaction = await createPendingTransaction();
    const payload = { request: { token: 'fixture-reconcile', operation: 'purchase' } };
    await sisp.models.transactions.update(transaction.id, { payload });
    await sisp.models.invoices.createForTransaction(transaction);
    const event = vi.fn();
    const callback = vi.fn();
    sisp.on('transaction:reconciled', event);
    sisp.on('payment:completed', callback);
    gatewayResponds({ result: true, transactionSuccess: true });

    await sisp.reconcilePending();

    expect(event).toHaveBeenCalledExactlyOnceWith({
      transaction: expect.objectContaining({
        id: transaction.id,
        status: 'completed',
        payload: expect.objectContaining({ request: { operation: 'purchase' } }),
      }),
    });
    expect(await sisp.models.invoices.findByTransaction(transaction.id)).toMatchObject({
      status: 'paid',
    });
    expect(callback).not.toHaveBeenCalled();
  });

  it('emits a failed result once even when stale pending records are reconciled concurrently', async () => {
    const transaction = await createPendingTransaction();
    const event = vi.fn();
    sisp.on('transaction:reconciled', event);
    gatewayResponds({ result: true, transactionSuccess: false });

    const results = await Promise.all([
      sisp.reconcileTransactionStatus(transaction),
      sisp.reconcileTransactionStatus(transaction),
    ]);

    expect(results.map(({ status }) => status)).toEqual(['failed', 'failed']);
    expect(event).toHaveBeenCalledExactlyOnceWith({
      transaction: expect.objectContaining({ id: transaction.id, status: 'failed' }),
    });
  });

  it('does not overwrite a final state saved while a status lookup is in progress', async () => {
    const transaction = await createPendingTransaction();
    const event = vi.fn();
    sisp.on('transaction:reconciled', event);
    fetchMock.mockImplementationOnce(async () => {
      await sisp.models.transactions.update(transaction.id, { status: 'completed' });
      return new Response(JSON.stringify({ result: true, transactionSuccess: false }), {
        headers: { 'content-type': 'application/json' },
      });
    });

    expect((await sisp.reconcileTransactionStatus(transaction)).status).toBe('completed');
    expect(event).not.toHaveBeenCalled();
  });

  it('does not emit a result when the gateway cannot confirm a status', async () => {
    const transaction = await createPendingTransaction();
    const event = vi.fn();
    sisp.on('transaction:reconciled', event);

    for (const response of [
      { result: false },
      { result: true },
      { result: true, transactionSuccess: 'false' },
    ]) {
      gatewayResponds(response);
      expect((await sisp.reconcileTransactionStatus(transaction)).status).toBe('pending');
    }
    expect(event).not.toHaveBeenCalled();
  });
});
