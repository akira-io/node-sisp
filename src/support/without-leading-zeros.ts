export function withoutLeadingZeros(value: string | undefined): string {
  const trimmed = value?.trim() ?? '';
  const parsed = /^([+-]?)(\d+)$/.exec(trimmed);

  if (parsed === null) {
    return trimmed;
  }

  const [, sign, rawDigits = ''] = parsed;
  const digits = rawDigits.replace(/^0+(?=\d)/, '');

  return sign === '-' && digits !== '0' ? `-${digits}` : digits;
}
