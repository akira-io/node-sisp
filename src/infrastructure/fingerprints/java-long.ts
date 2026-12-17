export function javaLong(value: string): string {
  const trimmed = value.trim();

  if (trimmed === '') {
    return '';
  }

  if (!/^\d+$/.test(trimmed)) {
    throw new TypeError('Invalid numeric value.');
  }

  return BigInt(trimmed).toString();
}
