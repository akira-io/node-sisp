import type { TransactionRecord } from '../records';
import { storedRequestToken } from './stored-request-token';

export function transactionForOutput(transaction: TransactionRecord): TransactionRecord {
  const payload = omitTokens(transaction.payload);

  return {
    ...transaction,
    payload: carriesToken(transaction) ? withoutPaymentFingerprint(payload) : payload,
  };
}

function carriesToken(transaction: TransactionRecord): boolean {
  return (
    transaction.tokenized ||
    (transaction.token_id ?? null) !== null ||
    storedRequestToken(transaction.payload) !== ''
  );
}

function withoutPaymentFingerprint(payload: unknown): unknown {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return payload;
  }

  const { fingerprint: _paymentFingerprint, ...rest } = payload as Record<string, unknown>;

  return rest;
}

function omitTokens(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(omitTokens);
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !key.toLowerCase().includes('token'))
      .map(([key, entry]) => [key, omitTokens(entry)]),
  );
}
