import { describe, expect, it } from 'vitest';
import {
  payloadWithRefundChanges,
  refundEntries,
  refundEntryAmount,
  refundEntryRequest,
} from '../../src/application/actions/refund-entries';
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

  it.each([
    [{ request: { transactionCode: '4' } }, { transactionCode: '4' }],
    [{ request: ['4'] }, {}],
    [{ request: 'signed' }, {}],
    [{}, {}],
  ])('reads the request of %j', (entry, expected) => {
    expect(refundEntryRequest(entry)).toEqual(expected);
  });

  it('changes only the given entry and keeps the rest of the payload', () => {
    const total = { amount: 1500, request: { transactionCode: '4' } };
    const partial = { amount: 500, request: { transactionCode: '8' } };
    const transaction = withPayload({ client_receipt: 'R', refunds: [partial, total, null] });
    const [, refund] = refundEntries(transaction);

    if (refund === undefined) throw new Error('refund missing');

    expect(
      payloadWithRefundChanges(transaction, refund, { submissionStatus: 'confirmed' }),
    ).toEqual({
      client_receipt: 'R',
      refunds: [partial, { ...total, submissionStatus: 'confirmed' }, null],
    });
  });
});
