import { describe, expect, it } from 'vitest';
import { panLastFour } from '../../src/infrastructure/fingerprints/pan-last-four';

describe('panLastFour', () => {
  it.each([
    ['************4321', '4321'],
    ['4321', '4321'],
  ])('keeps the last four characters of %j', (pan, lastFour) => {
    expect(panLastFour(pan)).toBe(lastFour);
  });

  it.each(['', '321'])('refuses a PAN of fewer than four characters (%j)', (pan) => {
    expect(() => panLastFour(pan)).toThrow(RangeError);
  });
});
