import {
  type TransactionRecord,
  transactionPayloadRecord,
} from '../../infrastructure/storage/knex/records';

export type RefundEntry = Record<string, unknown>;

export function refundEntries(transaction: TransactionRecord): RefundEntry[] {
  const refunds = transactionPayloadRecord(transaction).refunds;

  if (!Array.isArray(refunds)) {
    return [];
  }

  return refunds.filter(
    (refund): refund is RefundEntry =>
      typeof refund === 'object' && refund !== null && !Array.isArray(refund),
  );
}

export function refundEntryAmount(refund: RefundEntry): number | string {
  const amount = refund.amount;

  if (typeof amount === 'number' || typeof amount === 'string') {
    return amount;
  }

  return 0;
}
