export function normalizeTransactionCode(value: unknown): string | null {
  if (typeof value === 'string') {
    return value === '' ? null : value;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  return null;
}
