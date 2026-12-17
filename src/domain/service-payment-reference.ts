import { withoutLeadingZeros } from '../support/without-leading-zeros';
import { TransactionCode } from './enums/transaction-code';

export const SERVICE_REFERENCE_LENGTHS = Object.freeze({
  entityCode: 5,
  referenceNumber: 9,
} as const);

export type ServiceReferenceField = keyof typeof SERVICE_REFERENCE_LENGTHS;

export const SERVICE_REFERENCE_FIELDS = Object.freeze(
  Object.keys(SERVICE_REFERENCE_LENGTHS) as ServiceReferenceField[],
);

export function serviceReferenceMessage(
  field: ServiceReferenceField,
  transactionCode: string = TransactionCode.ServicePayment,
): string {
  const bound = isRecharge(transactionCode) ? 'at most' : 'exactly';

  return `The ${field} must be ${bound} ${SERVICE_REFERENCE_LENGTHS[field]} digits.`;
}

export function serviceReferenceErrors(
  fields: readonly string[],
  transactionCode: string = TransactionCode.ServicePayment,
): Record<string, string[]> {
  return Object.fromEntries(
    fields
      .filter(isServiceReferenceField)
      .map((field) => [field, [serviceReferenceMessage(field, transactionCode)]]),
  );
}

export function serviceReference(
  field: ServiceReferenceField,
  transactionCode: string,
  value: unknown,
): string | null {
  const text = digitText(value);
  const length = SERVICE_REFERENCE_LENGTHS[field];

  if (text === null || text.length === 0 || !isDigits(text)) {
    return null;
  }

  const fits = isRecharge(transactionCode) ? text.length <= length : text.length === length;

  return fits ? text : null;
}

export function acceptsServiceReference(
  field: ServiceReferenceField,
  transactionCode: string,
  value: unknown,
): boolean {
  if (isRecharge(transactionCode) && isBlank(value)) {
    return true;
  }

  return serviceReference(field, transactionCode, value) !== null;
}

export function sameServiceReference(sent: unknown, echoed: string): boolean {
  return comparableReference(sent) === withoutLeadingZeros(echoed);
}

export function isServiceReferenceSent(value: unknown): boolean {
  return comparableReference(value) !== '';
}

export function fitsEchoedServiceReference(field: ServiceReferenceField, echoed: string): boolean {
  const text = echoed.trim();

  return isDigits(text) && text.length <= SERVICE_REFERENCE_LENGTHS[field];
}

export function carriesServiceReference(transactionCode: string): boolean {
  return transactionCode === TransactionCode.ServicePayment || isRecharge(transactionCode);
}

function comparableReference(value: unknown): string {
  return withoutLeadingZeros(digitText(value) ?? '');
}

function isRecharge(transactionCode: string): boolean {
  return transactionCode === TransactionCode.PhoneRecharge;
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

function isServiceReferenceField(field: string): field is ServiceReferenceField {
  return Object.hasOwn(SERVICE_REFERENCE_LENGTHS, field);
}

function digitText(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  return null;
}

function isDigits(value: string): boolean {
  for (const character of value) {
    if (character < '0' || character > '9') {
      return false;
    }
  }

  return true;
}
