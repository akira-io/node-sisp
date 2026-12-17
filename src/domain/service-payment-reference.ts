const ENTITY_CODE_LENGTH = 5;
const REFERENCE_NUMBER_LENGTH = 9;

export function serviceEntityCode(value: string): string | null {
  return exactDigitText(value, ENTITY_CODE_LENGTH);
}

export function serviceReferenceNumber(value: string): string | null {
  return exactDigitText(value, REFERENCE_NUMBER_LENGTH);
}

export function isServiceEntityCode(value: unknown): boolean {
  return exactDigitText(value, ENTITY_CODE_LENGTH) !== null;
}

export function isServiceReferenceNumber(value: unknown): boolean {
  return exactDigitText(value, REFERENCE_NUMBER_LENGTH) !== null;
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
