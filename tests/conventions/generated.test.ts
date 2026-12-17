import { describe, expect, it } from 'vitest';
import { isGeneratedPath } from '../../scripts/conventions/generated';

describe('isGeneratedPath', () => {
  it.each([
    ['src/support/countries.generated.ts', true],
    ['tests/fixtures/vectors.generated.ts', true],
    ['src/support/countries.generated.mjs', false],
    ['src/support/countries.ts', false],
    ['src/support/generated.ts', false],
    ['src/support/countries.generated.json', false],
  ])('%s -> %s', (path, expected) => {
    expect(isGeneratedPath(path)).toBe(expected);
  });
});
