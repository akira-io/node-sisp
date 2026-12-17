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

export function refundEntryRequest(refund: RefundEntry): Record<string, unknown> {
  const request = refund.request;

  if (typeof request === 'object' && request !== null && !Array.isArray(request)) {
    return request as Record<string, unknown>;
  }

  return {};
}

export function payloadWithRefundChanges(
  transaction: TransactionRecord,
  refund: RefundEntry,
  changes: RefundEntry,
): Record<string, unknown> {
  const payload = transactionPayloadRecord(transaction);
  const refunds = Array.isArray(payload.refunds) ? payload.refunds : [];

  return {
    ...payload,
    refunds: refunds.map((entry) => (entry === refund ? { ...entry, ...changes } : entry)),
  };
}
