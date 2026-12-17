export function panLastFour(pan: string): string {
  if (pan.length < 4) {
    throw new RangeError('PAN has fewer than four characters.');
  }

  return pan.slice(-4);
}
