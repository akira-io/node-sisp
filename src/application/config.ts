import type { CallbackPipe, PaymentPipe } from '../core/contracts/pipes';
import type { SispStorage } from '../core/contracts/storage';
import { assertPaymentTransactionCode } from '../domain/policies/payment-transaction-code';
import {
  type PaymentValidationConfig,
  resolvePaymentValidation,
} from '../domain/policies/payment-validation';
import { type SispCredentials, sispCredentials } from '../domain/value-objects/sisp-credentials';
import type { HttpRequestInfo } from '../infrastructure/http/request-info';
import {
  generateMerchantReference,
  generateMerchantSession,
  generateTimeStamp,
} from '../support/generators';
import { booleanSetting } from '../support/settings';
import { assertSafeEnvironment } from './environment-guards';
import type { EventErrorHandler } from './events';
import {
  type DeepPartial,
  type RateLimiting,
  type RateLimitRule,
  resolveRateLimiting,
} from './rate-limiting';
import type { SideEffectErrorHandler } from './side-effects';
import { resolveTokenLifecycle, type TokenLifecycleConfig } from './token-lifecycle-config';
import {
  DEFAULT_TRANSACTION_STATUS,
  type TransactionStatusConfig,
} from './transaction-status-config';

export { DEFAULT_TRANSACTION_STATUS, type TransactionStatusConfig };

export interface SispPipelineCustomizers {
  payment?: (defaults: PaymentPipe[]) => PaymentPipe[];
  callback?: (defaults: CallbackPipe[]) => CallbackPipe[];
}

export interface SispTables {
  transactions: string;
  transactionItems: string;
  transactionAttempts: string;
  paymentIntents: string;
  invoices: string;
  requestMetadata: string;
  rateLimits: string;
  blacklist: string;
  transactionLogs: string;
  tokens: string;
}

export interface SispGenerators {
  merchantReference: () => string;
  merchantSession: () => string;
  timeStamp: () => string;
}

export interface IdentifierGenerationConfig {
  maxAttempts: number;
  collisionRetrySleepMs: number;
}

export interface RetryConfig {
  maxAttempts: number;
}

export interface IdempotencyConfig {
  enabled: boolean;
  requestKeys: string[];
  excludeFromHash: string[];
}

export interface SecuritySettings {
  collectMetadata: boolean;
  clientIp: ((request: HttpRequestInfo) => string | null) | null;
  metadataRetentionDays: number | null;
}

export type SispDatabaseConnection = string | object | (() => object | Promise<object>);
export interface SispDatabaseConfig {
  client: 'better-sqlite3' | 'pg' | 'mysql2';
  connection: SispDatabaseConnection;
  autoMigrate?: boolean;
}

export interface SispConfig {
  posId: string;
  posAutCode: string;
  storage?: SispStorage;
  database?: SispDatabaseConfig;
  url?: string;
  driver?: string;
  sandbox?: boolean;
  allowSandboxInProduction?: boolean;
  allowWeakAppKey?: boolean;
  currency?: string;
  languageMessages?: string;
  fingerprintVersion?: string;
  is3DSec?: '0' | '1';
  transactionCode?: string;
  urlMerchantResponse?: string;
  redirectUrl?: string;
  frontendResultUrl?: string;
  appKey?: string;
  previousAppKeys?: string[];
  baseUrl?: string;
  basePath?: string;
  allowRetry?: boolean;
  tables?: Partial<SispTables>;
  rateLimiting?: DeepPartial<RateLimiting>;
  security?: Partial<SecuritySettings>;
  generators?: Partial<SispGenerators>;
  identifierGeneration?: Partial<IdentifierGenerationConfig>;
  retry?: Partial<RetryConfig>;
  idempotency?: Partial<IdempotencyConfig>;
  paymentValidation?: Partial<PaymentValidationConfig>;
  tokens?: Partial<TokenLifecycleConfig>;
  pipelines?: SispPipelineCustomizers;
  onEventListenerError?: EventErrorHandler;
  onSideEffectError?: SideEffectErrorHandler;
  transactionStatus?: Partial<TransactionStatusConfig>;
}

export interface ResolvedSharedConfig {
  posId: string;
  posAutCode: string;
  url: string;
  driver: string | null;
  sandbox: boolean;
  currency: string;
  languageMessages: string;
  fingerprintVersion: string;
  is3DSec: string;
  transactionCode: string;
  urlMerchantResponse: string | null;
  redirectUrl: string;
  frontendResultUrl: string | null;
  appKey: string | null;
  previousAppKeys: readonly string[];
  baseUrl: string;
  basePath: string;
  generators: SispGenerators;
  paymentValidation: PaymentValidationConfig;
  onEventListenerError: EventErrorHandler | null;
  onSideEffectError: SideEffectErrorHandler | null;
  transactionStatus: TransactionStatusConfig;
}

export interface ResolvedSispConfig extends ResolvedSharedConfig {
  database: Required<SispDatabaseConfig> | undefined;
  allowRetry: boolean;
  tables: SispTables;
  rateLimiting: RateLimiting;
  security: SecuritySettings;
  identifierGeneration: IdentifierGenerationConfig;
  retry: RetryConfig;
  idempotency: IdempotencyConfig;
  tokens: TokenLifecycleConfig;
  pipelines: SispPipelineCustomizers;
}

export const DEFAULT_TABLES: SispTables = {
  transactions: 'sisp_transactions',
  transactionItems: 'sisp_transaction_items',
  transactionAttempts: 'sisp_transaction_attempts',
  paymentIntents: 'sisp_payment_intents',
  invoices: 'sisp_invoices',
  requestMetadata: 'sisp_request_metadata',
  rateLimits: 'sisp_rate_limits',
  blacklist: 'sisp_blacklist',
  transactionLogs: 'sisp_transaction_logs',
  tokens: 'sisp_tokens',
};
const DEFAULT_IDENTIFIER_GENERATION: IdentifierGenerationConfig = {
  maxAttempts: 5,
  collisionRetrySleepMs: 1000,
};

const DEFAULT_RETRY: RetryConfig = { maxAttempts: 3 };

const DEFAULT_IDEMPOTENCY: IdempotencyConfig = {
  enabled: true,
  requestKeys: ['idempotency_key', 'checkout_intent_id'],
  excludeFromHash: ['_token', '_csrf', '_method', 'csrf_token', 'authenticity_token'],
};

export function resolveConfig(config: SispConfig): ResolvedSispConfig {
  const hasStorage = config.storage != null;
  const hasDatabase = config.database != null;

  if (hasStorage && hasDatabase) {
    throw new Error('Provide either `storage` or `database`, not both.');
  }

  if (!hasStorage && !hasDatabase) {
    throw new Error('Either `storage` or `database` must be provided.');
  }

  if (hasStorage && (config.previousAppKeys?.length ?? 0) > 0) {
    throw new Error(
      '`previousAppKeys` cannot be honoured with a caller-provided `storage`: pass { current, previous } as the app key to createDrizzleStorage, createPrismaStorage or KnexStorage.create instead.',
    );
  }

  const sandbox = booleanSetting(config.sandbox, false);
  const appKey = config.appKey ?? null;

  assertSafeEnvironment(
    sandbox || config.driver === 'sandbox',
    booleanSetting(config.allowSandboxInProduction, false),
    appKey,
    booleanSetting(config.allowWeakAppKey, false),
  );

  const database =
    config.database != null
      ? {
          client: config.database.client,
          connection: config.database.connection,
          autoMigrate: booleanSetting(config.database.autoMigrate, sandbox),
        }
      : undefined;

  return {
    posId: config.posId,
    posAutCode: config.posAutCode,
    database,
    url: config.url ?? '',
    driver: config.driver ?? null,
    sandbox,
    currency: config.currency ?? '132',
    languageMessages: config.languageMessages ?? 'EN',
    fingerprintVersion: config.fingerprintVersion ?? '1',
    is3DSec: config.is3DSec ?? '0',
    transactionCode: assertPaymentTransactionCode(config.transactionCode ?? '1'),
    urlMerchantResponse: config.urlMerchantResponse ?? null,
    redirectUrl: config.redirectUrl ?? '/',
    frontendResultUrl: config.frontendResultUrl ?? null,
    appKey,
    previousAppKeys: config.previousAppKeys ?? [],
    baseUrl: config.baseUrl ?? '',
    basePath: normalizeBasePath(config.basePath ?? '/sisp'),
    allowRetry: booleanSetting(config.allowRetry, true),
    tables: { ...DEFAULT_TABLES, ...config.tables },
    rateLimiting: resolveRateLimiting(config.rateLimiting),
    security: {
      collectMetadata: booleanSetting(config.security?.collectMetadata, true),
      clientIp: config.security?.clientIp ?? null,
      metadataRetentionDays: config.security?.metadataRetentionDays ?? null,
    },
    generators: {
      merchantReference:
        config.generators?.merchantReference ?? (() => generateMerchantReference()),
      merchantSession: config.generators?.merchantSession ?? (() => generateMerchantSession()),
      timeStamp: config.generators?.timeStamp ?? (() => generateTimeStamp()),
    },
    identifierGeneration: {
      ...DEFAULT_IDENTIFIER_GENERATION,
      ...config.identifierGeneration,
    },
    retry: { ...DEFAULT_RETRY, ...config.retry },
    idempotency: {
      ...DEFAULT_IDEMPOTENCY,
      ...config.idempotency,
    },
    paymentValidation: resolvePaymentValidation(config.paymentValidation, config.currency ?? '132'),
    tokens: resolveTokenLifecycle(config.tokens),
    pipelines: config.pipelines ?? {},
    onEventListenerError: config.onEventListenerError ?? null,
    onSideEffectError: config.onSideEffectError ?? null,
    transactionStatus: { ...DEFAULT_TRANSACTION_STATUS, ...config.transactionStatus },
  };
}

export function credentialsFromConfig(config: ResolvedSharedConfig): SispCredentials {
  return sispCredentials({
    posId: config.posId,
    posAutCode: config.posAutCode,
    currency: config.currency,
    url: config.url,
    languageMessages: config.languageMessages,
    fingerprintVersion: config.fingerprintVersion,
    is3DSec: config.is3DSec,
    sandbox: config.sandbox,
    urlMerchantResponse: config.urlMerchantResponse,
  });
}

export function normalizeBasePath(basePath: string): string {
  const segments = basePath.split('/').filter((segment) => segment !== '');

  return segments.length === 0 ? '' : `/${segments.join('/')}`;
}

export function routeUrl(config: ResolvedSharedConfig, route: string): string {
  return `${config.baseUrl}${config.basePath}/${route}`;
}

export type { DeepPartial, RateLimiting, RateLimitRule };
