import { TransactionStatus } from '../../../domain/enums/transaction-status';
import {
  fitsEchoedServiceReference,
  isServiceReferenceSent,
  SERVICE_REFERENCE_FIELDS,
  type ServiceReferenceField,
  sameServiceReference,
} from '../../../domain/service-payment-reference';
import type { CallbackPayload } from '../../../domain/value-objects/callback-payload';
import { isGatewayTimestamp } from '../../../domain/value-objects/token-enrollment-response';
import { mapTransactionStatus } from '../../actions/map-transaction-status';

type SentServiceReference = Partial<Record<ServiceReferenceField, string | null>>;

export function echoesSentReference(sent: SentServiceReference, payload: CallbackPayload): boolean {
  const sentFields = SERVICE_REFERENCE_FIELDS.filter((field) =>
    isServiceReferenceSent(sent[field]),
  );

  if (
    sentFields.length === 0 ||
    mapTransactionStatus(payload.messageType) !== TransactionStatus.Completed
  ) {
    return true;
  }

  return (
    isGatewayTimestamp(payload.timeStamp) &&
    SERVICE_REFERENCE_FIELDS.every((field) =>
      fitsEchoedServiceReference(field, echoed(payload, field)),
    ) &&
    sentFields.every((field) => sameServiceReference(sent[field], echoed(payload, field)))
  );
}

function echoed(payload: CallbackPayload, field: ServiceReferenceField): string {
  return field === 'entityCode' ? payload.entityCode : payload.reference;
}
