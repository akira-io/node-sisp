import { TransactionStatus } from '../../../domain/enums/transaction-status';
import {
  SERVICE_REFERENCE_FIELDS,
  type ServiceReferenceField,
  sameServiceReference,
} from '../../../domain/service-payment-reference';
import type { CallbackPayload } from '../../../domain/value-objects/callback-payload';
import { mapTransactionStatus } from '../../actions/map-transaction-status';

type SentServiceReference = Partial<Record<ServiceReferenceField, string | null>>;

export function echoesSentReference(sent: SentServiceReference, payload: CallbackPayload): boolean {
  if (mapTransactionStatus(payload.messageType) !== TransactionStatus.Completed) {
    return true;
  }

  return SERVICE_REFERENCE_FIELDS.every(
    (field) =>
      sent[field] === undefined || sameServiceReference(sent[field], echoed(payload, field)),
  );
}

function echoed(payload: CallbackPayload, field: ServiceReferenceField): string {
  return field === 'entityCode' ? payload.entityCode : payload.reference;
}
