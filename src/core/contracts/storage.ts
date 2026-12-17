import type { InvoiceStatus } from '../../domain/enums/invoice-status';
import type {
  BlacklistRecord,
  InvoiceRecord,
  PaymentIntentRecord,
  RequestMetadataRecord,
  TokenRecord,
  TransactionAttemptRecord,
  TransactionItemRecord,
  TransactionLogRecord,
  TransactionRecord,
} from '../../domain/records';
import type {
  BlacklistEntry,
  ListByTransactionOptions,
  ListTokensOptions,
  ListTransactionsOptions,
  NewRequestMetadata,
  NewTokenRecord,
  NewTokenRequestPair,
  NewTransaction,
  RateLimitHit,
  TokenChanges,
  TokenUsage,
  TransactionAttemptChanges,
  TransactionChanges,
} from '../../domain/storage-types';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import type { TransactionItemData } from '../../domain/value-objects/transaction-item-data';
import type { MaintenanceRepository } from './maintenance';

export interface TransactionRepository {
  create(data: NewTransaction): Promise<TransactionRecord>;
  findById(id: number): Promise<TransactionRecord | null>;
  findByIdForUpdate(id: number): Promise<TransactionRecord | null>;
  findByRefAndSession(
    merchantRef: string,
    merchantSession: string,
  ): Promise<TransactionRecord | null>;
  findByRefAndSessionForUpdate(
    merchantRef: string,
    merchantSession: string,
  ): Promise<TransactionRecord | null>;
  findByRef(merchantRef: string): Promise<TransactionRecord | null>;
  findByGatewayTransactionId(transactionId: string): Promise<TransactionRecord | null>;
  list(options?: ListTransactionsOptions): Promise<TransactionRecord[]>;
  listPendingForReconciliation(cutoffIso: string, limit: number): Promise<TransactionRecord[]>;
  tokenUsage(tokenId: number): Promise<TokenUsage>;
  update(id: number, changes: TransactionChanges): Promise<TransactionRecord>;
}

export interface TransactionItemRepository {
  createMany(transactionId: number, items: readonly TransactionItemData[]): Promise<void>;
  listByTransaction(
    transactionId: number,
    options?: ListByTransactionOptions,
  ): Promise<TransactionItemRecord[]>;
}

export interface TransactionAttemptRepository {
  createForPayment(
    transaction: TransactionRecord,
    paymentRequest: PaymentRequest,
    supersedeCurrent?: boolean,
  ): Promise<TransactionAttemptRecord>;
  createFromTransaction(transaction: TransactionRecord): Promise<TransactionAttemptRecord>;
  findByRefAndSession(
    merchantRef: string,
    merchantSession: string,
  ): Promise<TransactionAttemptRecord | null>;
  findByRefAndSessionForUpdate(
    merchantRef: string,
    merchantSession: string,
  ): Promise<TransactionAttemptRecord | null>;
  listByTransaction(
    transactionId: number,
    options?: ListByTransactionOptions,
  ): Promise<TransactionAttemptRecord[]>;
  existsByTransaction(transactionId: number): Promise<boolean>;
  currentByTransaction(transactionId: number): Promise<TransactionAttemptRecord | null>;
  update(id: number, changes: TransactionAttemptChanges): Promise<TransactionAttemptRecord>;
}

export interface PaymentIntentRepository {
  reserve(idempotencyKey: string, requestHash?: string | null): Promise<boolean>;
  findByKey(idempotencyKey: string): Promise<PaymentIntentRecord | null>;
  submit(idempotencyKey: string, transactionId: number): Promise<void>;
  fail(idempotencyKey: string, reason: string, transactionId?: number | null): Promise<void>;
}

export interface InvoiceRepository {
  createForTransaction(transaction: TransactionRecord): Promise<InvoiceRecord>;
  findByTransaction(transactionId: number): Promise<InvoiceRecord | null>;
  updateStatus(transactionId: number, status: InvoiceStatus): Promise<void>;
}

export interface TransactionLogRepository {
  listByTransaction(
    transactionId: number,
    options?: ListByTransactionOptions,
  ): Promise<TransactionLogRecord[]>;
}

export interface BlacklistRepository {
  find(type: string, value: string): Promise<BlacklistRecord | null>;
  isBlacklisted(type: string, value: string): Promise<boolean>;
  add(entry: BlacklistEntry): Promise<BlacklistRecord>;
  remove(type: string, value: string): Promise<boolean>;
}

export interface RateLimitRepository {
  hit(params: RateLimitHit): Promise<boolean>;
}

export interface RequestMetadataRepository {
  create(data: NewRequestMetadata): Promise<void>;
  listByTransaction(
    transactionId: number,
    options?: ListByTransactionOptions,
  ): Promise<RequestMetadataRecord[]>;
  purgeOlderThan(cutoffIso: string, limit: number): Promise<number>;
  countOlderThan(cutoffIso: string): Promise<number>;
}

export interface TokenRepository {
  create(input: NewTokenRecord): Promise<TokenRecord>;
  findById(id: number): Promise<TokenRecord | null>;
  findByEnrollmentRequest(
    merchantRef: string,
    merchantSession: string,
  ): Promise<TokenRecord | null>;
  findByCancellationRequest(
    merchantRef: string,
    merchantSession: string,
  ): Promise<TokenRecord | null>;
  findActiveByHash(posId: string, hashes: readonly string[]): Promise<TokenRecord | null>;
  listByOwner(
    posId: string,
    ownerReference: string,
    options?: ListTokensOptions,
  ): Promise<TokenRecord[]>;
  lockById(id: number): Promise<TokenRecord | null>;
  update(id: number, changes: TokenChanges): Promise<TokenRecord>;
}

export interface TokenRequestPairRepository {
  claim(pair: NewTokenRequestPair): Promise<void>;
}

export interface SispStorageRepositories {
  transactions: TransactionRepository;
  transactionItems: TransactionItemRepository;
  transactionAttempts: TransactionAttemptRepository;
  paymentIntents: PaymentIntentRepository;
  invoices: InvoiceRepository;
  transactionLogs: TransactionLogRepository;
  blacklist: BlacklistRepository;
  rateLimits: RateLimitRepository;
  requestMetadata: RequestMetadataRepository;
  tokens: TokenRepository;
  tokenRequestPairs: TokenRequestPairRepository;
  maintenance: MaintenanceRepository;
}

export interface SispStorageTx extends SispStorageRepositories {}

export interface PayloadCipherKeys {
  current: string | null;
  previous?: readonly string[];
}

export interface TokenCrypto {
  hasCurrentKey(): boolean;
  seal(token: string): string;
  open(envelope: string): string;
  lookupKeys(): readonly Buffer[];
}

export interface SispStorage extends SispStorageRepositories {
  tokenCrypto(): TokenCrypto;
  transaction<T>(work: (tx: SispStorageTx) => Promise<T>): Promise<T>;
  migrate?(): Promise<void>;
  destroy(): Promise<void>;
}
