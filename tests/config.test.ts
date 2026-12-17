import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TABLES, resolveConfig, type SispConfig } from '../src/application/config';
import { UnsupportedTokenLifecyclePaymentError } from '../src/domain/errors/exceptions';
import { stubStorage } from './helpers/stub-storage';

const minimalConfig: SispConfig = {
  posId: '90051',
  posAutCode: 'TEST_POS_AUT_CODE',
  database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
};

describe('environment guards', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses sandbox mode in production unless explicitly allowed', () => {
    vi.stubEnv('NODE_ENV', 'production');

    expect(() => resolveConfig({ ...minimalConfig, sandbox: true })).toThrow(
      'SISP sandbox mode is disabled when NODE_ENV is production',
    );
    expect(() => resolveConfig({ ...minimalConfig, driver: 'sandbox' })).toThrow(
      'SISP sandbox mode is disabled when NODE_ENV is production',
    );
    expect(
      resolveConfig({ ...minimalConfig, sandbox: true, allowSandboxInProduction: true }).sandbox,
    ).toBe(true);
  });

  it('requires a strong appKey outside sandbox mode', () => {
    expect(() => resolveConfig({ ...minimalConfig, appKey: 'short' })).toThrow(
      'SISP appKey must be at least 32 characters outside sandbox mode.',
    );
    expect(resolveConfig({ ...minimalConfig, sandbox: true, appKey: 'short' }).appKey).toBe(
      'short',
    );
    expect(
      resolveConfig({ ...minimalConfig, appKey: 'app-key-with-thirty-two-characters!' }).appKey,
    ).toBe('app-key-with-thirty-two-characters!');
    expect(resolveConfig({ ...minimalConfig, appKey: 'short', allowWeakAppKey: true }).appKey).toBe(
      'short',
    );
    expect(resolveConfig({ ...minimalConfig, appKey: '' }).appKey).toBe('');
    expect(() => resolveConfig({ ...minimalConfig, driver: 'sandbox' })).not.toThrow();
  });
});

describe('resolveConfig', () => {
  it('applies the same defaults as config/sisp.php', () => {
    const resolved = resolveConfig(minimalConfig);

    expect(resolved.currency).toBe('132');
    expect(resolved.languageMessages).toBe('EN');
    expect(resolved.fingerprintVersion).toBe('1');
    expect(resolved.is3DSec).toBe('0');
    expect(resolved.transactionCode).toBe('1');
    expect(resolved.redirectUrl).toBe('/');
    expect(resolved.sandbox).toBe(false);
    expect(resolved.driver).toBeNull();
    expect(resolved.allowRetry).toBe(true);
    expect(resolved.tables).toEqual(DEFAULT_TABLES);
    expect(resolved.database?.autoMigrate).toBe(false);
    expect(resolved.rateLimiting.enabled).toBe(true);
    expect(resolved.rateLimiting.perIp).toEqual({ enabled: true, limit: 100, windowSeconds: 3600 });
    expect(resolved.rateLimiting.perIpStatus).toEqual({
      enabled: true,
      limit: 3600,
      windowSeconds: 3600,
    });
    expect(resolved.rateLimiting.perMerchant).toEqual({
      enabled: false,
      limit: 500,
      windowSeconds: 3600,
    });
    expect(resolved.rateLimiting.perUser).toEqual({
      enabled: true,
      limit: 50,
      windowSeconds: 3600,
    });
    expect(resolved.security.collectMetadata).toBe(true);
    expect(resolved.security.clientIp).toBeNull();
    expect(resolved.security.metadataRetentionDays).toBeNull();
    expect(resolved.identifierGeneration).toEqual({
      maxAttempts: 5,
      collisionRetrySleepMs: 1000,
    });
    expect(resolved.retry).toEqual({ maxAttempts: 3 });
    expect(resolved.idempotency).toEqual({
      enabled: true,
      requestKeys: ['idempotency_key', 'checkout_intent_id'],
      excludeFromHash: ['_token', '_csrf', '_method', 'csrf_token', 'authenticity_token'],
    });
    expect(resolved.paymentValidation).toMatchObject({
      maxAmount: 10_000_000,
      allowedCurrencies: ['132'],
      allowClientTransactionCode: false,
    });
  });

  it('defaults previousAppKeys to an empty list', () => {
    const resolved = resolveConfig(minimalConfig);

    expect(resolved.previousAppKeys).toEqual([]);
  });

  it('carries previousAppKeys through', () => {
    const resolved = resolveConfig({
      ...minimalConfig,
      appKey: 'new-key',
      previousAppKeys: ['old-key'],
      allowWeakAppKey: true,
    });

    expect(resolved.previousAppKeys).toEqual(['old-key']);
  });

  it('refuses previousAppKeys alongside a caller-provided storage', () => {
    const withStorage: SispConfig = {
      posId: '90051',
      posAutCode: 'TEST_POS_AUT_CODE',
      storage: stubStorage(),
    };

    expect(() =>
      resolveConfig({
        ...withStorage,
        appKey: 'new-key',
        previousAppKeys: ['old-key'],
        allowWeakAppKey: true,
      }),
    ).toThrow('`previousAppKeys` cannot be honoured with a caller-provided `storage`');

    expect(() => resolveConfig({ ...withStorage, previousAppKeys: [] })).not.toThrow();
  });

  it('keeps user overrides', () => {
    const resolved = resolveConfig({
      ...minimalConfig,
      sandbox: true,
      currency: '978',
      tables: { transactions: 'custom_transactions' },
      rateLimiting: { perIp: { limit: 5 } },
      identifierGeneration: { maxAttempts: 2, collisionRetrySleepMs: 0 },
      retry: { maxAttempts: 2 },
      idempotency: { enabled: false, requestKeys: ['payment_key'] },
      paymentValidation: {
        maxAmount: 1000,
        allowedCurrencies: ['132', '978'],
        allowClientTransactionCode: true,
      },
      database: { client: 'better-sqlite3', connection: ':memory:', autoMigrate: false },
    });

    expect(resolved.sandbox).toBe(true);
    expect(resolved.currency).toBe('978');
    expect(resolved.tables.transactions).toBe('custom_transactions');
    expect(resolved.tables.invoices).toBe('sisp_invoices');
    expect(resolved.rateLimiting.perIp.limit).toBe(5);
    expect(resolved.rateLimiting.perIp.windowSeconds).toBe(3600);
    expect(resolved.rateLimiting.perIpStatus.limit).toBe(3600);
    expect(resolved.identifierGeneration.maxAttempts).toBe(2);
    expect(resolved.identifierGeneration.collisionRetrySleepMs).toBe(0);
    expect(resolved.retry.maxAttempts).toBe(2);
    expect(resolved.idempotency.enabled).toBe(false);
    expect(resolved.idempotency.requestKeys).toEqual(['payment_key']);
    expect(resolved.paymentValidation.maxAmount).toBe(1000);
    expect(resolved.paymentValidation.allowedCurrencies).toEqual(['132', '978']);
    expect(resolved.paymentValidation.allowClientTransactionCode).toBe(true);
    expect(resolved.database?.autoMigrate).toBe(false);
  });

  it('normalizes runtime boolean strings', () => {
    const resolved = resolveConfig({
      ...minimalConfig,
      sandbox: 'true',
      allowRetry: 'false',
      rateLimiting: {
        enabled: 'false',
        perIp: { enabled: 'false' },
      },
      security: { collectMetadata: 'false' },
      database: { ...minimalConfig.database, autoMigrate: 'false' },
    } as unknown as SispConfig);

    expect(resolved.sandbox).toBe(true);
    expect(resolved.database?.autoMigrate).toBe(false);
    expect(resolved.allowRetry).toBe(false);
    expect(resolved.rateLimiting.enabled).toBe(false);
    expect(resolved.rateLimiting.perIp.enabled).toBe(false);
    expect(resolved.security.collectMetadata).toBe(false);
  });

  it('carries a configured metadataRetentionDays through', () => {
    const resolved = resolveConfig({
      ...minimalConfig,
      security: { metadataRetentionDays: 90 },
    });

    expect(resolved.security.metadataRetentionDays).toBe(90);
  });

  it('accepts a connection provider function, matching knex rotating-credential support', () => {
    const connection = (): Record<string, unknown> => ({
      host: 'db.internal',
      user: 'app',
      password: 'rotated-token',
      database: 'sisp',
    });

    const resolved = resolveConfig({
      ...minimalConfig,
      database: { client: 'pg', connection },
    });

    expect(resolved.database?.connection).toBe(connection);
    expect(typeof resolved.database?.connection).toBe('function');
  });

  it('defaults auto-migrate on for sandbox databases', () => {
    const resolved = resolveConfig({ ...minimalConfig, sandbox: true });

    expect(resolved.database?.autoMigrate).toBe(true);
  });

  it('provides default generators matching the SISP formats', () => {
    const resolved = resolveConfig(minimalConfig);

    expect(resolved.generators.merchantReference()).toMatch(/^R[0-9a-z]{14}$/);
    expect(resolved.generators.merchantSession()).toMatch(/^S[0-9a-z]{14}$/);
    expect(resolved.generators.timeStamp()).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it('allows custom generators', () => {
    const resolved = resolveConfig({
      ...minimalConfig,
      generators: { merchantReference: () => 'R-fixed' },
    });

    expect(resolved.generators.merchantReference()).toBe('R-fixed');
    expect(resolved.generators.merchantSession()).toMatch(/^S[0-9a-z]{14}$/);
  });
});

describe('transactionCode guard', () => {
  it.each(['5', '7'])('refuses token lifecycle transactionCode %s', (transactionCode) => {
    expect(() => resolveConfig({ ...minimalConfig, transactionCode })).toThrow(
      UnsupportedTokenLifecyclePaymentError,
    );
    expect(() => resolveConfig({ ...minimalConfig, transactionCode })).toThrow(
      'transactionCode 5 and 7 are token operations; configure 1, 2, 3 or 6 and use sisp.tokens.',
    );
  });

  it.each(['1', '2', '3', '6'])('accepts transactionCode %s', (transactionCode) => {
    expect(resolveConfig({ ...minimalConfig, transactionCode }).transactionCode).toBe(
      transactionCode,
    );
  });
});
