import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  type TokenEnrollmentResponse,
  tokenEnrollmentResponseFrom,
} from '../../src/domain/value-objects/token-enrollment-response';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';
import { javaLong } from '../../src/infrastructure/fingerprints/java-long';
import {
  tokenEnrollmentFingerprintInput,
  validateTokenEnrollmentFingerprint,
} from '../../src/infrastructure/fingerprints/token-enrollment-fingerprint';

const secret = 'SECRET';

const basePost: Record<string, unknown> = {
  messageType: 'A',
  merchantRespMerchantRef: ' REF1 ',
  merchantRespMerchantSession: 'SESS1',
  merchantRespMessageID: 'MSG9',
  merchantResp: '00',
  merchantRespCP: '0000100',
  merchantRespTid: '0000042',
  merchantRespTimeStamp: '2026-12-17 10:00:05',
  merchantRespPan: '************3335',
  token: ' 123456789 ',
  tokenDescription: ' My card ',
  maxNumberOfTransactions: '12',
  maxAmountAllowed: '1500.5',
  limitDate: '2027-03-31',
  resultFingerPrint: 'placeholder',
};

const expectedInput =
  'SECRETAREF1SESS1MSG9' +
  '0010042' +
  '2026-12-17 10:00:05' +
  '123456789My card' +
  '15005001220270331' +
  '3335';

function response(overrides: Record<string, unknown> = {}): TokenEnrollmentResponse {
  const parsed = tokenEnrollmentResponseFrom({ ...basePost, ...overrides });

  if (parsed === null) {
    throw new Error('fixture rejected');
  }

  return parsed;
}

function signed(overrides: Record<string, unknown> = {}): TokenEnrollmentResponse {
  const unsigned = response(overrides);

  return response({
    ...overrides,
    resultFingerPrint: sha512Base64(tokenEnrollmentFingerprintInput(secret, unsigned)),
  });
}

describe('tokenEnrollmentFingerprintInput', () => {
  it('concatenates the fields in the documented order', () => {
    expect(tokenEnrollmentFingerprintInput(secret, response())).toBe(expectedInput);
  });
});

describe('validateTokenEnrollmentFingerprint', () => {
  it('accepts a fingerprint equal to the hash of the literal string', () => {
    const received = response({ resultFingerPrint: sha512Base64(expectedInput) });

    expect(validateTokenEnrollmentFingerprint(secret, received)).toBe(true);
  });

  it('rejects a different secret', () => {
    expect(validateTokenEnrollmentFingerprint('OTHER', signed())).toBe(false);
  });

  it.each([
    ['token', { token: '123456780' }],
    ['tokenDescription', { tokenDescription: 'My cars' }],
    ['maxAmountAllowed', { maxAmountAllowed: '1500.6' }],
    ['maxNumberOfTransactions', { maxNumberOfTransactions: '13' }],
    ['limitDate', { limitDate: '2027-03-30' }],
    ['pan', { merchantRespPan: '************3336' }],
  ])('rejects a tampered %s', (_field, tampered) => {
    const original = signed();
    const forged = response({ ...tampered, resultFingerPrint: original.fingerprint });

    expect(validateTokenEnrollmentFingerprint(secret, original)).toBe(true);
    expect(validateTokenEnrollmentFingerprint(secret, forged)).toBe(false);
  });

  it('rejects a PAN shorter than four characters', () => {
    expect(validateTokenEnrollmentFingerprint(secret, response({ merchantRespPan: '123' }))).toBe(
      false,
    );
  });

  it('rejects a non numeric clearing period without throwing', () => {
    expect(validateTokenEnrollmentFingerprint(secret, response({ merchantRespCP: 'AB' }))).toBe(
      false,
    );
  });
});

describe('tokenEnrollmentResponseFrom', () => {
  it('keeps the received text untrimmed', () => {
    const received = response();

    expect(received.merchantRef).toBe(' REF1 ');
    expect(received.tokenDescription).toBe(' My card ');
    expect(received.limitDate).toBe('2027-03-31');
  });

  it.each([
    ['an impossible date', { limitDate: '2027-02-30' }],
    ['a wrongly formatted date', { limitDate: '31/03/2027' }],
    ['an empty amount', { maxAmountAllowed: '' }],
    ['a non decimal amount', { maxAmountAllowed: '12,5' }],
    ['a fractional transaction count', { maxNumberOfTransactions: '1.5' }],
    ['a transaction count above two digits', { maxNumberOfTransactions: '100' }],
    ['an amount with fourteen integer digits', { maxAmountAllowed: '12345678901234' }],
    ['an empty token', { token: '' }],
    ['a blank token', { token: '   ' }],
    ['an amount with more than three decimals', { maxAmountAllowed: '1500.0005' }],
    ['a token of eight digits', { token: '12345678' }],
    ['a token of ten digits', { token: '1234567890' }],
    ['a token with a letter', { token: '12345678A' }],
    ['a timestamp with surrounding blanks', { merchantRespTimeStamp: ' 2026-12-17 10:00:05 ' }],
    ['a timestamp in ISO form', { merchantRespTimeStamp: '2026-12-17T10:00:05' }],
    ['a timestamp without seconds', { merchantRespTimeStamp: '2026-12-17 10:00' }],
    ['a timestamp with an extra digit', { merchantRespTimeStamp: '2026-12-17 10:00:051' }],
    ['an empty timestamp', { merchantRespTimeStamp: '' }],
  ])('returns null for %s', (_name, overrides) => {
    expect(tokenEnrollmentResponseFrom({ ...basePost, ...overrides })).toBeNull();
  });

  it('keeps the token out of JSON, string and inspection output', () => {
    const received = response();

    expect(JSON.stringify(received)).not.toContain('123456789');
    expect(JSON.parse(JSON.stringify(received))).toMatchObject({ merchantSession: 'SESS1' });
    expect(String(received)).not.toContain('123456789');
    expect(inspect(received)).not.toContain('123456789');
    expect(received.token).toBe('123456789');
    expect({ ...received }).not.toHaveProperty('token');
    expect(Object.isFrozen(received.toJSON())).toBe(true);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(response())).toBe(true);
  });
});

describe('javaLong', () => {
  it.each([
    ['0000100', '100'],
    ['  42 ', '42'],
    ['', ''],
    ['   ', ''],
    ['0', '0'],
  ])('normalises %j to %j', (input, output) => {
    expect(javaLong(input)).toBe(output);
  });

  it.each(['AB', '-1', '1.5'])('throws for %j', (input) => {
    expect(() => javaLong(input)).toThrow();
  });
});
