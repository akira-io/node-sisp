import { describe, expect, it } from 'vitest';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';
import {
  generatePaymentFingerprint,
  type PaymentFingerprintData,
} from '../../src/infrastructure/fingerprints/payment-fingerprint';

const secret = 'SECRET';
const base: PaymentFingerprintData = {
  amount: '10',
  timeStamp: '2026-12-17 09:00:00',
  merchantRef: 'R1',
  merchantSession: 'S1',
  posID: '90051',
  currency: '132',
  transactionCode: '2',
};
const head = [secret, '2026-12-17 09:00:00', '10000', 'R1', 'S1', '90051', '132', '2'].join('');

describe('generatePaymentFingerprint', () => {
  it.each([
    ['00001', '1'],
    ['00100', '100'],
    ['10001', '10001'],
    ['00000', '0'],
    [' 00042 ', '42'],
  ])('signs the entity code %j as %s', (entityCode, signed) => {
    expect(generatePaymentFingerprint(secret, { ...base, entityCode })).toBe(
      sha512Base64(`${head}${signed}`),
    );
  });

  it.each([
    ['000001', '1'],
    ['001000', '1000'],
    ['100001', '100001'],
  ])('signs the reference number %j as %s', (referenceNumber, signed) => {
    expect(generatePaymentFingerprint(secret, { ...base, referenceNumber })).toBe(
      sha512Base64(`${head}${signed}`),
    );
  });

  it('keeps every digit of a reference beyond the safe integer range', () => {
    expect(
      generatePaymentFingerprint(secret, { ...base, referenceNumber: '0009007199254740993' }),
    ).toBe(sha512Base64(`${head}9007199254740993`));
  });

  it.each(['', '   '])('leaves out an entity code and a reference number of %j', (blank) => {
    expect(
      generatePaymentFingerprint(secret, { ...base, entityCode: blank, referenceNumber: blank }),
    ).toBe(sha512Base64(head));
  });

  it.each([
    ['+2389912345', '2389912345'],
    ['-0005', '-5'],
    ['-000', '0'],
  ])('reads the signed reference %j as Java Long.parseLong does, %s', (referenceNumber, signed) => {
    expect(generatePaymentFingerprint(secret, { ...base, referenceNumber })).toBe(
      sha512Base64(`${head}${signed}`),
    );
  });

  it('signs a reference that is not a number as trimmed text', () => {
    expect(generatePaymentFingerprint(secret, { ...base, referenceNumber: ' 238 991 ' })).toBe(
      sha512Base64(`${head}238 991`),
    );
  });

  it('places the entity code, the reference number and the token in that order', () => {
    expect(
      generatePaymentFingerprint(secret, {
        ...base,
        token: ' TOKEN ',
        referenceNumber: '0002',
        entityCode: '0001',
      }),
    ).toBe(sha512Base64(`${head}12TOKEN`));
  });
});
