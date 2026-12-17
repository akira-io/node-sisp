import { describe, expect, it } from 'vitest';
import {
  generateMerchantReference,
  generateMerchantSession,
  generateTimeStamp,
  MERCHANT_IDENTIFIER_MAX_LENGTH,
  randomCharacters,
} from '../../src/support/generators';

const fixedDate = new Date(2024, 0, 15, 14, 30, 5);

describe('generators', () => {
  it('builds a merchant reference within the SISP 15-character limit', () => {
    const reference = generateMerchantReference(fixedDate);

    expect(reference).toMatch(/^R[0-9a-z]+$/);
    expect(reference.length).toBe(MERCHANT_IDENTIFIER_MAX_LENGTH);
  });

  it('builds a merchant session within the SISP 15-character limit', () => {
    const session = generateMerchantSession(fixedDate);

    expect(session).toMatch(/^S[0-9a-z]+$/);
    expect(session.length).toBe(MERCHANT_IDENTIFIER_MAX_LENGTH);
  });

  it.each([
    new Date(2001, 0, 1, 0, 0, 0),
    new Date(2058, 11, 31, 23, 59, 59),
    new Date(2059, 6, 1, 0, 0, 0),
    new Date(2500, 0, 1, 0, 0, 0),
  ])('keeps identifiers at exactly the 15-character width on %s', (date) => {
    expect(generateMerchantReference(date)).toHaveLength(MERCHANT_IDENTIFIER_MAX_LENGTH);
    expect(generateMerchantSession(date)).toHaveLength(MERCHANT_IDENTIFIER_MAX_LENGTH);
  });

  it('adds entropy for identifiers generated in the same second', () => {
    const references = new Set(
      Array.from({ length: 32 }, () => generateMerchantReference(fixedDate)),
    );
    const sessions = new Set(Array.from({ length: 32 }, () => generateMerchantSession(fixedDate)));

    expect(references.size).toBe(32);
    expect(sessions.size).toBe(32);
  });

  it('formats the SISP timestamp as Y-m-d H:i:s', () => {
    expect(generateTimeStamp(fixedDate)).toBe('2024-01-15 14:30:05');
  });

  it('defaults to the current clock', () => {
    expect(generateMerchantReference()).toMatch(/^R[0-9a-z]+$/);
    expect(generateMerchantSession()).toMatch(/^S[0-9a-z]+$/);
    expect(generateTimeStamp()).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });
});

describe('randomCharacters', () => {
  it('draws the requested number of characters from the given alphabet only', () => {
    expect(randomCharacters('0123456789', 9)).toMatch(/^\d{9}$/);
    expect(randomCharacters('ab', 32)).toMatch(/^[ab]{32}$/);
    expect(randomCharacters('xyz', 0)).toBe('');
  });
});
