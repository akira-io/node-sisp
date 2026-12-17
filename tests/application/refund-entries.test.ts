import { describe, expect, it } from 'vitest';
import { refundEntries, refundEntryAmount } from '../../src/application/actions/refund-entries';
import type { TransactionRecord } from '../../src/domain/records';

function withPayload(payload: unknown): TransactionRecord {
  return { payload } as TransactionRecord;
}

describe('refund entries', () => {
  it('keeps only object entries from the payload', () => {
    const entry = { amount: 500, request: { transactionCode: '8' } };

    expect(refundEntries(withPayload({ refunds: [entry, null, 'x', [1]] }))).toEqual([entry]);
  });

  it.each([
    null,
    'text',
    { refunds: 'nope' },
    {},
  ])('reads no entries from payload %j', (payload) => {
    expect(refundEntries(withPayload(payload))).toEqual([]);
  });

  it.each([
    [{ amount: 500 }, 500],
    [{ amount: '12.50' }, '12.50'],
    [{ amount: null }, 0],
    [{}, 0],
  ])('reads the amount of %j', (entry, expected) => {
    expect(refundEntryAmount(entry)).toBe(expected);
  });
});
