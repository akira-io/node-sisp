export const SERVICE_REFERENCE_LENGTHS = Object.freeze({
  entityCode: 5,
  referenceNumber: 9,
} as const);

export type ServiceReferenceField = keyof typeof SERVICE_REFERENCE_LENGTHS;

export function serviceReferenceMessage(field: ServiceReferenceField): string {
  return `The ${field} must be exactly ${SERVICE_REFERENCE_LENGTHS[field]} digits.`;
}

export function serviceReferenceErrors(fields: readonly string[]): Record<string, string[]> {
  return Object.fromEntries(
    fields
      .filter(isServiceReferenceField)
      .map((field) => [field, [serviceReferenceMessage(field)]]),
  );
}

export function serviceEntityCode(value: string): string | null {
  return exactDigitText(value, SERVICE_REFERENCE_LENGTHS.entityCode);
}

export function serviceReferenceNumber(value: string): string | null {
  return exactDigitText(value, SERVICE_REFERENCE_LENGTHS.referenceNumber);
}

export function isServiceEntityCode(value: unknown): boolean {
  return exactDigitText(value, SERVICE_REFERENCE_LENGTHS.entityCode) !== null;
}

export function isServiceReferenceNumber(value: unknown): boolean {
  return exactDigitText(value, SERVICE_REFERENCE_LENGTHS.referenceNumber) !== null;
}

function isServiceReferenceField(field: string): field is ServiceReferenceField {
  return Object.hasOwn(SERVICE_REFERENCE_LENGTHS, field);
}

function exactDigitText(value: unknown, length: number): string | null {
  const text = digitText(value);

  if (text === null || text.length !== length || !isDigits(text)) {
    return null;
  }

  return text;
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
