import { describe, expect, it } from 'vitest';
import { verifiedCallbackPayload as publicVerifiedCallbackPayload } from '../../src';
import { callbackPayloadFrom } from '../../src/domain/value-objects/callback-payload';
import {
  generateCallbackFingerprint,
  validateCallbackFingerprint,
  verifiedCallbackPayload,
} from '../../src/infrastructure/fingerprints/callback-fingerprint';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';

const secret = 'SECRET';

const basePost: Record<string, unknown> = {
  messageType: 'B',
  merchantRespMerchantRef: ' REF1 ',
  merchantRespMerchantSession: ' SESS1 ',
  merchantRespMessageID: ' MSG9 ',
  merchantResp: ' C ',
  merchantRespCP: '0000100',
  merchantRespTid: '0000042',
  merchantRespPurchaseAmount: '25.5',
  merchantRespTimeStamp: '2026-12-17 10:00:05',
  merchantRespClientReceipt: ' RCPT ',
  merchantRespReloadCode: ' 0123 ',
  merchantRespReferenceNumber: ' 007 ',
  merchantRespEntityCode: ' 0101 ',
};

const javaInput = 'SECRETBREF1SESS1MSG9C1004225500' + '2026-12-17 10:00:05RCPT01230070101';

function javaSigned(overrides: Record<string, unknown> = {}) {
  return callbackPayloadFrom({
    ...basePost,
    resultFingerPrint: sha512Base64(javaInput),
    ...overrides,
  });
}

function currentSigned(overrides: Record<string, unknown> = {}) {
  const post = { ...basePost, ...overrides };

  return callbackPayloadFrom({
    ...post,
    resultFingerPrint: generateCallbackFingerprint(secret, callbackPayloadFrom(post)),
  });
}

describe('validateCallbackFingerprint on a token payment response B', () => {
  it('accepts a B signed with the formula of the other success responses', () => {
    expect(validateCallbackFingerprint(secret, currentSigned())).toBe(true);
  });

  it('accepts a B signed with the formula of the SISP Java example and an empty approval code', () => {
    expect(validateCallbackFingerprint(secret, javaSigned())).toBe(true);
  });

  it('accepts a B whose gateway id only the current formula can sign', () => {
    expect(validateCallbackFingerprint(secret, currentSigned({ merchantRespTid: 'TID-1' }))).toBe(
      true,
    );
  });

  it.each([
    ['merchantRespMerchantRef', 'REF2'],
    ['merchantRespPurchaseAmount', '25.6'],
    ['merchantRespReferenceNumber', '7'],
    ['merchantRespEntityCode', '101'],
    ['merchantRespClientReceipt', 'OTHER'],
  ])('rejects a Java signed B whose %s changed', (field, value) => {
    expect(validateCallbackFingerprint(secret, javaSigned({ [field]: value }))).toBe(false);
  });

  it('rejects a B signed with the current formula whose merchantRef changed', () => {
    const signed = currentSigned();

    expect(validateCallbackFingerprint(secret, { ...signed, merchantRef: 'REF2' })).toBe(false);
  });

  it('rejects a Java signed B checked with another secret', () => {
    expect(validateCallbackFingerprint('OTHER', javaSigned())).toBe(false);
  });

  it('rejects an empty fingerprint when neither formula can read the response', () => {
    const unreadable = javaSigned({ merchantRespPurchaseAmount: 'abc', resultFingerPrint: '' });

    expect(validateCallbackFingerprint(secret, unreadable)).toBe(false);
  });

  it('rejects an empty fingerprint when only the Java formula cannot read the response', () => {
    const unreadable = javaSigned({ merchantRespTid: 'TID-1', resultFingerPrint: '' });

    expect(validateCallbackFingerprint(secret, unreadable)).toBe(false);
  });

  it('keeps the Java formula of B away from a purchase 8', () => {
    const purchaseInput = javaInput.replace('SECRETB', 'SECRET8');

    expect(purchaseInput).not.toBe(javaInput);
    expect(
      validateCallbackFingerprint(
        secret,
        javaSigned({ messageType: '8', resultFingerPrint: sha512Base64(purchaseInput) }),
      ),
    ).toBe(false);
  });

  it('rejects a Java signed B whose amount was dropped and its digits shifted into the gateway id', () => {
    const { merchantRespPurchaseAmount: _amount, ...withoutAmount } = basePost;
    const shifted = callbackPayloadFrom({
      ...withoutAmount,
      merchantRespTid: '422550',
      resultFingerPrint: sha512Base64(javaInput),
    });

    expect(shifted.amountProvided).toBe(false);
    expect(validateCallbackFingerprint(secret, shifted)).toBe(false);
  });
});

describe('verifiedCallbackPayload on a token payment response B', () => {
  const unsigned = {
    merchantRespPan: '************9999',
    merchantRespAdditionalErrorMessage: 'forged note',
    merchantRespErrorCode: 'E1',
    merchantRespErrorDetail: 'forged detail',
    merchantRespErrorDescription: 'forged description',
  };

  it('blanks the fields the Java formula does not sign', () => {
    expect(verifiedCallbackPayload(secret, javaSigned(unsigned))).toMatchObject({
      pan: '',
      additionalErrorMessage: '',
      errorCode: '',
      errorDetail: '',
      errorDescription: '',
      merchantRef: ' REF1 ',
    });
  });

  it('keeps the payload of a B the current formula signs', () => {
    const signed = currentSigned(unsigned);

    expect(verifiedCallbackPayload(secret, signed)).toBe(signed);
  });

  it('is exported from the package entry point', () => {
    expect(publicVerifiedCallbackPayload).toBe(verifiedCallbackPayload);
  });

  it('returns null for a B neither formula signs', () => {
    expect(verifiedCallbackPayload('OTHER', javaSigned(unsigned))).toBeNull();
  });
});
