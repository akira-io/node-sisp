import type { TokenStatus } from '../../domain/enums/token-status';
import type { TokenRecord } from '../../domain/records';
import type { NewTokenRecord, TokenChanges } from '../../domain/storage-types';
import { looksLikeEnvelope } from './knex/encryption';

type TokenRow = Record<string, unknown>;

const WRITABLE_COLUMNS = [
  'owner_reference',
  'token',
  'token_hash',
  'description',
  'pan_last4',
  'minimum_amount_cents',
  'max_transactions',
  'max_amount_cents',
  'limit_date',
  'status',
  'enrollment_merchant_ref',
  'enrollment_merchant_session',
  'cancellation_merchant_ref',
  'cancellation_merchant_session',
  'enrollment_message_id',
  'cancellation_message_id',
  'activated_at',
  'cancelled_at',
  'updated_at',
] as const satisfies readonly (keyof TokenChanges)[];

export const TOKEN_TIMESTAMP_COLUMNS = ['activated_at', 'cancelled_at', 'updated_at'] as const;

export function tokenInsertValues(input: NewTokenRecord, timestamp: string): TokenRow {
  const values: TokenRow = { pos_id: input.pos_id };

  for (const column of WRITABLE_COLUMNS) {
    values[column] = input[column as keyof NewTokenRecord] ?? null;
  }

  assertSealedToken(values.token);

  return { ...values, created_at: timestamp, updated_at: timestamp };
}

export function tokenUpdateValues(changes: TokenChanges, timestamp: string): TokenRow {
  const values: TokenRow = {};

  for (const column of WRITABLE_COLUMNS) {
    if (column in changes && changes[column] !== undefined) {
      values[column] = changes[column];
    }
  }

  assertSealedToken(values.token);

  return { ...values, updated_at: changes.updated_at ?? timestamp };
}

function assertSealedToken(token: unknown): void {
  if (token === null || token === undefined) {
    return;
  }

  if (typeof token !== 'string' || !looksLikeEnvelope(token)) {
    throw new Error('The tokens repository only stores a sealed vinti4 token.');
  }
}

export function tokenRecordFromRow(row: TokenRow): TokenRecord {
  return {
    id: Number(row.id),
    pos_id: String(row.pos_id),
    owner_reference: String(row.owner_reference),
    token: nullableString(row.token),
    token_hash: nullableString(row.token_hash),
    description: nullableString(row.description),
    pan_last4: nullableString(row.pan_last4),
    minimum_amount_cents: Number(row.minimum_amount_cents),
    max_transactions: nullableNumber(row.max_transactions),
    max_amount_cents: nullableNumber(row.max_amount_cents),
    limit_date: calendarDate(row.limit_date),
    status: row.status as TokenStatus,
    enrollment_merchant_ref: String(row.enrollment_merchant_ref),
    enrollment_merchant_session: String(row.enrollment_merchant_session),
    cancellation_merchant_ref: nullableString(row.cancellation_merchant_ref),
    cancellation_merchant_session: nullableString(row.cancellation_merchant_session),
    enrollment_message_id: nullableString(row.enrollment_message_id),
    cancellation_message_id: nullableString(row.cancellation_message_id),
    activated_at: isoTimestamp(row.activated_at),
    cancelled_at: isoTimestamp(row.cancelled_at),
    created_at: isoTimestamp(row.created_at),
    updated_at: isoTimestamp(row.updated_at),
  };
}

function nullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function nullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

function isoTimestamp(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  return value instanceof Date ? value.toISOString() : String(value);
}

function calendarDate(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (!(value instanceof Date)) {
    return String(value).slice(0, 10);
  }

  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');

  return `${value.getFullYear()}-${month}-${day}`;
}
