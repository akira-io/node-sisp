import type { Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BuildRequestPayloadAction } from '../../src/application/actions/build-request-payload';
import { StoreRequestMetadataAction } from '../../src/application/actions/store-request-metadata';
import {
  credentialsFromConfig,
  type ResolvedSispConfig,
  resolveConfig,
} from '../../src/application/config';
import { PaymentContext } from '../../src/application/pipelines/payment/payment-context';
import { BuildPaymentRequest } from '../../src/application/pipelines/payment/pipes/build-payment-request';
import { CaptureRequestMetadata } from '../../src/application/pipelines/payment/pipes/capture-request-metadata';
import { EnforceRateLimits } from '../../src/application/pipelines/payment/pipes/enforce-rate-limits';
import { EnsureIpIsNotBlacklisted } from '../../src/application/pipelines/payment/pipes/ensure-ip-is-not-blacklisted';
import { PersistTransaction } from '../../src/application/pipelines/payment/pipes/persist-transaction';
import { ProcessPaymentPipeline } from '../../src/application/pipelines/payment/process-payment-pipeline';
import { StaticCredentialsResolver } from '../../src/core/contracts/credentials-resolver';
import { TransactionCode } from '../../src/domain/enums/transaction-code';
import {
  BlacklistedIdentifierError,
  RateLimitExceededError,
} from '../../src/domain/errors/exceptions';
import {
  PaymentOperationKind,
  paymentAttemptOperation,
  paymentRequestOperation,
  transactionPaymentOperation,
} from '../../src/domain/value-objects/payment-operation';
import type { HttpRequestInfo } from '../../src/infrastructure/http/request-info';
import { runMigrations } from '../../src/infrastructure/storage/knex/auto-migrate';
import { PayloadCipher } from '../../src/infrastructure/storage/knex/encryption';
import { KnexStorage } from '../../src/infrastructure/storage/knex/knex-storage';
import type { Invoice } from '../../src/infrastructure/storage/knex/models/invoice';
import { RequestMetadata } from '../../src/infrastructure/storage/knex/models/request-metadata';
import type { TransactionAttempt } from '../../src/infrastructure/storage/knex/models/transaction-attempt';
import type { TransactionItem } from '../../src/infrastructure/storage/knex/models/transaction-item';

let db: Knex;
let config: ResolvedSispConfig;
let pipeline: ProcessPaymentPipeline;
let storage: KnexStorage;
let attempts: TransactionAttempt;
let items: TransactionItem;
let invoices: Invoice;
let metadata: RequestMetadata;

beforeEach(async () => {
  config = resolveConfig({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    url: 'https://gateway.vinti4.test/payment',
    baseUrl: 'http://localhost:3000',
    appKey: 'app-key-with-thirty-two-characters!',
    rateLimiting: { perIp: { limit: 3, windowSeconds: 3600 }, perUser: { enabled: false } },
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });
  const database = config.database;

  if (!database) throw new Error('database config missing');

  storage = await KnexStorage.create(database, config.tables, config.appKey);
  db = storage.raw;
  await runMigrations(db, config.tables);

  attempts = storage.transactionAttempts;
  items = storage.transactionItems;
  invoices = storage.invoices;
  metadata = new RequestMetadata(db, config.tables, new PayloadCipher(config.appKey));

  const credentialsResolver = new StaticCredentialsResolver(credentialsFromConfig(config));
  const buildRequestPayload = new BuildRequestPayloadAction(config, credentialsResolver);

  pipeline = new ProcessPaymentPipeline([
    new EnsureIpIsNotBlacklisted(storage.blacklist),
    new EnforceRateLimits(
      storage.rateLimits,
      config.rateLimiting,
      credentialsResolver,
      config.appKey,
    ),
    new BuildPaymentRequest(buildRequestPayload),
    new PersistTransaction(config, storage, buildRequestPayload),
    new CaptureRequestMetadata(new StoreRequestMetadataAction(metadata)),
  ]);
});

afterEach(async () => {
  await storage.destroy();
});

function paymentRequest(): HttpRequestInfo {
  return {
    ip: '10.0.0.1',
    method: 'POST',
    path: '/sisp/payment',
    headers: {
      'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile Safari',
      'accept-language': 'pt-CV',
      authorization: 'Bearer secret-token',
    },
    query: {},
    body: {
      amount: 1500,
      customer_name: 'Kid',
      customer_email: 'kid@akira.cv',
      customer_phone: '+2389911223',
      company: 'Akira',
      items: [{ product_name: 'Plano Pro', quantity: 2, unit_price: 750, total_price: 1500 }],
    },
  };
}

function contextFor(amount = 1500): PaymentContext {
  return new PaymentContext({ amount }, paymentRequest());
}

describe('ProcessPaymentPipeline', () => {
  it('builds, persists, and audits a pending payment end to end', async () => {
    const context = await pipeline.run(contextFor());

    const request = context.requirePaymentRequest();
    const transaction = context.requireTransaction();

    expect(request.fingerprint).not.toBe('');
    expect(transaction.status).toBe('pending');
    expect(transaction.amount_cents).toBe(150000);
    expect(transaction.customer_email).toBe('kid@akira.cv');
    expect(transaction.payload).toMatchObject({ posID: '90051', amount: 1500 });

    const storedItems = await items.listByTransaction(transaction.id);

    expect(storedItems).toHaveLength(1);
    expect(storedItems[0]?.unit_price_cents).toBe(75000);
    expect(storedItems[0]?.total_price_cents).toBe(150000);

    const storedAttempts = await attempts.listByTransaction(transaction.id);

    expect(storedAttempts).toHaveLength(1);
    expect(storedAttempts[0]?.merchant_ref).toBe(transaction.merchant_ref);
    expect(storedAttempts[0]?.merchant_session).toBe(transaction.merchant_session);

    const invoice = await invoices.findByTransaction(transaction.id);

    expect(invoice?.status).toBe('pending');
    expect(invoice?.invoice_number).toMatch(/^INV-\d{6}-\d{6}$/);

    const requestMetadata = await metadata.listByTransaction(transaction.id);

    expect(requestMetadata).toHaveLength(1);
    expect(requestMetadata[0]?.is_mobile).toBe(true);
    expect(requestMetadata[0]?.device_type).toBe('mobile');
  });

  it.each([
    [TransactionCode.Purchase, '', PaymentOperationKind.Purchase],
    [TransactionCode.TokenPurchase, 'example-token', PaymentOperationKind.TokenPurchase],
    [TransactionCode.ServicePayment, 'example-token', PaymentOperationKind.TokenServicePayment],
    [TransactionCode.ServicePayment, '', PaymentOperationKind.ServicePayment],
    [TransactionCode.PhoneRecharge, 'example-token', PaymentOperationKind.TokenRecharge],
    [TransactionCode.PhoneRecharge, '', PaymentOperationKind.PhoneRecharge],
  ])('reports the original request operation for code %s (%j)', async (transactionCode, token, kind) => {
    const serviceReference =
      transactionCode === TransactionCode.ServicePayment
        ? { entityCode: '00123', referenceNumber: '000123456' }
        : {};
    const context = await pipeline.run(
      new PaymentContext(
        { amount: 1500, transactionCode, token, ...serviceReference },
        paymentRequest(),
      ),
    );
    const transaction = context.requireTransaction();
    const [attempt] = await attempts.listByTransaction(transaction.id);
    if (attempt === undefined) throw new Error('Stored payment attempt missing');

    const expected = { transactionCode, tokenized: token !== '', kind };
    expect(transaction.tokenized).toBe(token !== '');
    expect(transactionPaymentOperation(transaction)).toEqual(expected);
    expect(paymentAttemptOperation(attempt)).toEqual(expected);
    expect(paymentRequestOperation(context.requirePaymentRequest())).toEqual(expected);
  });

  it('keeps the payment token out of every plaintext transaction column', async () => {
    const context = await pipeline.run(
      new PaymentContext(
        {
          amount: 1500,
          transactionCode: TransactionCode.TokenPurchase,
          token: 'secret-card-token',
        },
        paymentRequest(),
      ),
    );

    const raw = await db(config.tables.transactions)
      .where('id', context.requireTransaction().id)
      .first();
    const plaintext = Object.entries(raw).filter(([column]) => column !== 'payload');

    expect(Boolean(raw.tokenized)).toBe(true);
    expect(JSON.stringify(plaintext)).not.toContain('secret-card-token');
    expect(String(raw.payload)).not.toContain('secret-card-token');
  });

  it('redacts sensitive headers in the captured metadata', async () => {
    const context = await pipeline.run(contextFor());

    const [stored] = await metadata.listByTransaction(context.requireTransaction().id);
    const customMetadata = stored?.custom_metadata as {
      headers: Record<string, unknown>;
      payload: Record<string, unknown>;
    };

    expect(customMetadata.headers.authorization).toBe('[redacted]');
    expect(customMetadata.payload.customer_email).toBe('[redacted]');
    expect(customMetadata.payload.amount).toBe(1500);
    expect(customMetadata.payload.company).toBe('Akira');
    expect(customMetadata.payload.customer_phone).toBe('[redacted]');

    const raw = await db(config.tables.requestMetadata).first();

    expect(JSON.parse(String(raw?.custom_metadata))).toMatch(/^sisp\.v2:/);
    expect(String(raw?.custom_metadata)).not.toContain('akira.cv');
  });

  it('rejects blacklisted IPs before any work happens', async () => {
    await storage.blacklist.add({ type: 'ip', value: '10.0.0.1', reason: 'fraud' });

    await expect(pipeline.run(contextFor())).rejects.toThrow(BlacklistedIdentifierError);
    await expect(pipeline.run(contextFor())).rejects.toThrow('Payment request blocked.');
    expect(await db(config.tables.transactions).first()).toBeUndefined();
  });

  it('enforces the per-IP rate limit', async () => {
    await pipeline.run(contextFor());
    await pipeline.run(contextFor());
    await pipeline.run(contextFor());

    await expect(pipeline.run(contextFor())).rejects.toThrow(RateLimitExceededError);
    await expect(pipeline.run(contextFor())).rejects.toThrow(
      'Too many payment requests. Try again later.',
    );
  });
});
