import type { TransactionRecord } from '../records';
import { storedRequestToken } from './stored-request-token';

export function transactionForOutput(transaction: TransactionRecord): TransactionRecord {
  const hiddenKey = carriesToken(transaction) ? isTokenOrFingerprintKey : isTokenKey;

  return { ...transaction, payload: omitKeys(transaction.payload, hiddenKey) };
}

function carriesToken(transaction: TransactionRecord): boolean {
  return (
    transaction.tokenized ||
    (transaction.token_id ?? null) !== null ||
    storedRequestToken(transaction.payload) !== ''
  );
}

function isTokenKey(key: string): boolean {
  return key.toLowerCase().includes('token');
}

function isTokenOrFingerprintKey(key: string): boolean {
  return isTokenKey(key) || key.toLowerCase().includes('fingerprint');
}

function omitKeys(value: unknown, hidden: (key: string) => boolean): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => omitKeys(entry, hidden));
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !hidden(key))
      .map(([key, entry]) => [key, omitKeys(entry, hidden)]),
  );
}
