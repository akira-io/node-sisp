import { describe, expect, it } from 'vitest';
import { callbackPayloadFrom } from '../../src/domain/value-objects/callback-payload';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';
import {
  tokenCancellationFingerprintInput,
  validateTokenCancellationFingerprint,
} from '../../src/infrastructure/fingerprints/token-cancellation-fingerprint';

const secret = 'SECRET';

const basePost: Record<string, unknown> = {
  messageType: 'C',
  merchantRespMerchantRef: ' REF1 ',
  merchantRespMerchantSession: ' SESS1 ',
  merchantRespMessageID: ' MSG9 ',
  merchantResp: ' 00 ',
  merchantRespCP: '0000100',
  merchantRespTid: '0000042',
  merchantRespPurchaseAmount: '0',
  merchantRespTimeStamp: '2026-12-17 10:00:05',
  resultFingerPrint: 'placeholder',
};

const expectedInput = 'SECRETCREF1SESS1MSG900' + '100' + '42' + '0' + '2026-12-17 10:00:05';

function payload(overrides: Record<string, unknown> = {}) {
  return callbackPayloadFrom({ ...basePost, ...overrides });
}

function signed(overrides: Record<string, unknown> = {}) {
  const unsigned = payload(overrides);

  return payload({
    ...overrides,
    resultFingerPrint: sha512Base64(tokenCancellationFingerprintInput(secret, unsigned)),
  });
}

describe('tokenCancellationFingerprintInput', () => {
  it('concatenates the fields in the order of the official example', () => {
    expect(tokenCancellationFingerprintInput(secret, payload())).toBe(expectedInput);
  });

  it('signs a missing amount as zero, whatever amount the payload holds', () => {
    const withoutAmount = { ...payload(), amount: '12.5', amountProvided: false };

    expect(tokenCancellationFingerprintInput(secret, withoutAmount)).toBe(expectedInput);
  });

  it('signs the amount in thousandths when the gateway sends one', () => {
    expect(
      tokenCancellationFingerprintInput(secret, payload({ merchantRespPurchaseAmount: '12.5' })),
    ).toBe('SECRETCREF1SESS1MSG900' + '100' + '42' + '12500' + '2026-12-17 10:00:05');
  });

  it('keeps the timestamp exactly as received', () => {
    expect(
      tokenCancellationFingerprintInput(secret, payload({ merchantRespTimeStamp: ' 2026-12-17 ' })),
    ).toBe('SECRETCREF1SESS1MSG900' + '100' + '42' + '0' + ' 2026-12-17 ');
  });
});

describe('validateTokenCancellationFingerprint', () => {
  it('accepts a correctly signed response', () => {
    expect(validateTokenCancellationFingerprint(secret, signed())).toBe(true);
  });

  it('accepts a response signed without an amount', () => {
    const { merchantRespPurchaseAmount, ...withoutAmount } = basePost;
    const unsigned = callbackPayloadFrom(withoutAmount);
    const response = callbackPayloadFrom({
      ...withoutAmount,
      resultFingerPrint: sha512Base64(tokenCancellationFingerprintInput(secret, unsigned)),
    });

    expect(validateTokenCancellationFingerprint(secret, response)).toBe(true);
  });

  it('rejects a response signed with another secret', () => {
    expect(validateTokenCancellationFingerprint('OTHER', signed())).toBe(false);
  });

  it('rejects a response whose fields changed after signing', () => {
    const forged = payload({
      ...basePost,
      merchantResp: '05',
      resultFingerPrint: signed().fingerprint,
    });

    expect(validateTokenCancellationFingerprint(secret, forged)).toBe(false);
  });

  it('rejects a response with a non numeric clearing period instead of throwing', () => {
    expect(validateTokenCancellationFingerprint(secret, payload({ merchantRespCP: 'abc' }))).toBe(
      false,
    );
  });
});
