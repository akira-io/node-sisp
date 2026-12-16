import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  callbackPayloadFrom,
  callbackPayloadToFormFields,
} from '../../src/domain/value-objects/callback-payload';
import {
  generateCallbackFingerprint,
  validateCallbackFingerprint,
} from '../../src/infrastructure/fingerprints/callback-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';

const token = computeToken('TEST_POS_AUT_CODE');

function signedPayload(overrides: Record<string, unknown> = {}) {
  const post: Record<string, unknown> = {
    messageType: '8',
    merchantRespCP: '01',
    merchantRespTid: 'TID-1',
    merchantRespMerchantRef: 'R1',
    merchantRespMerchantSession: 'S1',
    merchantRespPurchaseAmount: '1500',
    merchantRespTimeStamp: '2026-06-12 10:00:05',
    merchantResp: '00',
    ...overrides,
  };

  const fingerprint = generateCallbackFingerprint(token, callbackPayloadFrom(post));

  return callbackPayloadFrom({ ...post, resultFingerPrint: fingerprint });
}

describe('validateCallbackFingerprint', () => {
  it.each([
    'abc',
    '1e400',
    '99999999999999999999',
  ])('rejects a malformed amount %s instead of throwing', (amount) => {
    const payload = signedPayload();

    expect(
      validateCallbackFingerprint(token, { ...payload, amount, fingerprint: payload.fingerprint }),
    ).toBe(false);
  });

  it('accepts a correctly signed payload', () => {
    expect(validateCallbackFingerprint(token, signedPayload())).toBe(true);
  });

  it('verifies and round-trips a recharge with a signed gateway reload code', () => {
    const values = [
      token,
      'M',
      '01',
      'TID-1',
      'R1',
      'S1',
      '1500000',
      '',
      '',
      '00',
      '2026-06-12 10:00:05',
      '',
      '',
      '',
      '',
      '012345678901',
    ];
    const fingerprint = createHash('sha512').update(values.join(''), 'utf8').digest('base64');
    const payload = callbackPayloadFrom({
      messageType: 'M',
      transactionCode: '3',
      merchantRespCP: '01',
      merchantRespTid: 'TID-1',
      merchantRespMerchantRef: 'R1',
      merchantRespMerchantSession: 'S1',
      merchantRespPurchaseAmount: '1500',
      merchantRespTimeStamp: '2026-06-12 10:00:05',
      merchantResp: '00',
      merchantRespReloadCode: '012345678901',
      resultFingerPrint: fingerprint,
    });

    expect(validateCallbackFingerprint(token, payload)).toBe(true);
    expect(payload.reloadCode).toBe('012345678901');
    const fields = callbackPayloadToFormFields(payload);
    expect(fields.merchantRespReloadCode).toBe('012345678901');
    expect(fields).not.toHaveProperty('reloadCode');
    expect(validateCallbackFingerprint(token, callbackPayloadFrom(fields))).toBe(true);
  });

  it('rejects a tampered amount', () => {
    const payload = { ...signedPayload(), amount: '9999' };

    expect(validateCallbackFingerprint(token, payload)).toBe(false);
  });

  it('rejects a fingerprint of a different length', () => {
    const payload = { ...signedPayload(), fingerprint: 'short' };

    expect(validateCallbackFingerprint(token, payload)).toBe(false);
  });

  it('rejects a payload signed with another posAutCode', () => {
    expect(validateCallbackFingerprint(computeToken('other-code'), signedPayload())).toBe(false);
  });
});
