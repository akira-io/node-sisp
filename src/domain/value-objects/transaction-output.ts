import type { TransactionRecord } from '../records';

export function transactionForOutput(transaction: TransactionRecord): TransactionRecord {
  return { ...transaction, payload: omitTokens(transaction.payload) };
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
