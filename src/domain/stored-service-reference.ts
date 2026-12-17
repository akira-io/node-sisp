import type { TransactionRecord } from './records';
import type { ServiceReferenceField } from './service-payment-reference';

export function storedServiceReference(
  transaction: TransactionRecord,
  field: ServiceReferenceField,
): string | null {
  const column = field === 'entityCode' ? transaction.entity_code : transaction.reference_number;

  return column ?? requestReference(transaction.payload, field);
}

function requestReference(payload: unknown, field: ServiceReferenceField): string | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }

  const value = (payload as Record<string, unknown>)[field];

  return typeof value === 'string' ? value : null;
}
