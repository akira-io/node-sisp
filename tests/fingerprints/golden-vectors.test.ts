import { describe, expect, it } from 'vitest';
import { signGatewayRequest } from '../../src/application/actions/sign-gateway-request';
import { credentialsFromConfig, resolveConfig } from '../../src/application/config';
import { callbackPayloadFrom } from '../../src/domain/value-objects/callback-payload';
import { generateCallbackFingerprint } from '../../src/infrastructure/fingerprints/callback-fingerprint';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';
import { generatePaymentFingerprint } from '../../src/infrastructure/fingerprints/payment-fingerprint';
import { generateRefundFingerprint } from '../../src/infrastructure/fingerprints/refund-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import { toCents, toThousandths } from '../../src/support/sisp-amount';
import vectors from '../fixtures/golden-vectors.json';

const config = resolveConfig({
  posId: '90051',
  posAutCode: 'TEST_POS_AUT_CODE',
  database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
});

const invalidLegacyAmountValues = new Set(['', 'abc', '12abc', '1e3']);
const validAmountVectors = vectors.amounts.filter(
  ({ kind, value }) => kind !== 'string' || !invalidLegacyAmountValues.has(String(value)),
);
const invalidAmountVectors = vectors.amounts.filter(
  ({ kind, value }) => kind === 'string' && invalidLegacyAmountValues.has(String(value)),
);

describe('golden vectors generated from akira-io/laravel-sisp@2.x', () => {
  it.each(vectors.tokens)('token for posAutCode $posAutCode', ({ posAutCode, token }) => {
    expect(computeToken(posAutCode)).toBe(token);
  });

  it.each(validAmountVectors)('amount $value ($kind) to thousandths and cents', ({
    value,
    thousandths,
    cents,
  }) => {
    expect(toThousandths(value)).toBe(thousandths);
    expect(toCents(value)).toBe(cents);
  });

  it.each(invalidAmountVectors)('rejects invalid legacy amount $value', ({ value }) => {
    expect(() => toThousandths(value)).toThrow(
      'Invalid SISP amount. Use a dot as the decimal separator.',
    );
    expect(() => toCents(value)).toThrow(
      'Invalid SISP amount. Use a dot as the decimal separator.',
    );
  });

  it.each(vectors.payment)('payment request fingerprint for $data.merchantRef', ({
    posAutCode,
    data,
    fingerprint,
  }) => {
    expect(generatePaymentFingerprint(computeToken(posAutCode), data)).toBe(fingerprint);
  });

  it.each(vectors.callback)('callback fingerprint for messageType $post.messageType', ({
    posAutCode,
    post,
    fingerprint,
  }) => {
    const payload = callbackPayloadFrom(post);

    expect(generateCallbackFingerprint(computeToken(posAutCode), payload)).toBe(fingerprint);
  });

  it.each(vectors.refund)('refund fingerprint for transactionCode $data.transactionCode', ({
    posAutCode,
    data,
    fingerprint,
  }) => {
    expect(generateRefundFingerprint(computeToken(posAutCode), data)).toBe(fingerprint);
  });
});

describe('golden vector for the token enrollment request (transactionCode 5)', () => {
  const secret =
    'YWA0ctSRArxk5T86DOJbbHjSitPq8fM4Uh8AmZuNMBIQlIk5iB2yP+d+KpDsJoqZ/z7kcNFNa6pNS0T511FvxQ==';
  const preHash =
    `${secret}2026-12-17 09:00:00` +
    '25000' +
    'R20261217090000S20261217090000' +
    '90051' +
    '132' +
    '5';
  const fingerprint =
    '0j62IjcuEk+Uhxya3szUD+t7wRduvsMLmGQDZWeBG1gcFlXuKWtL8N2RABsohfAIh0TsGAj22Qd3xUjpReHFEA==';

  it('derives the secret and hashes the hand-written pre-hash string', () => {
    expect(computeToken('TEST_POS_AUT_CODE')).toBe(secret);
    expect(sha512Base64(preHash)).toBe(fingerprint);
  });

  it('is the fingerprint the enrollment request carries', () => {
    const request = signGatewayRequest(config, credentialsFromConfig(config), {
      merchantRef: 'R20261217090000',
      merchantSession: 'S20261217090000',
      amount: 25,
      currency: '132',
      timeStamp: '2026-12-17 09:00:00',
      transactionCode: '5',
      token: '',
      entityCode: '',
      referenceNumber: '',
      locale: 'pt_PT',
      purchaseRequest: '',
      urlMerchantResponse: 'http://localhost:3000/sisp/tokens/callback',
    });

    expect(request.fingerprint).toBe(fingerprint);
  });
});

describe('golden vector for a token payment request (transactionCode 6)', () => {
  const secret =
    'YWA0ctSRArxk5T86DOJbbHjSitPq8fM4Uh8AmZuNMBIQlIk5iB2yP+d+KpDsJoqZ/z7kcNFNa6pNS0T511FvxQ==';
  const preHash =
    `${secret}2026-12-17 09:00:00` +
    '25000' +
    'R20261217090000S20261217090000' +
    '90051' +
    '132' +
    '6' +
    '123456789';
  const fingerprint =
    'jnlGLbOA25Czhk+0LnKI9zEovUKUEWJqGnP72T2HKm+/wtnfi/N90jZNYp9qPF+LGE7Zo4NhWgVr7h0OZzMIWg==';

  it('hashes the hand-written pre-hash string that ends with the token', () => {
    expect(sha512Base64(preHash)).toBe(fingerprint);
  });

  it('is the fingerprint the token payment request carries', () => {
    const request = signGatewayRequest(config, credentialsFromConfig(config), {
      merchantRef: 'R20261217090000',
      merchantSession: 'S20261217090000',
      amount: 25,
      currency: '132',
      timeStamp: '2026-12-17 09:00:00',
      transactionCode: '6',
      token: ' 123456789 ',
      entityCode: '',
      referenceNumber: '',
      locale: 'pt_PT',
      purchaseRequest: '',
      urlMerchantResponse: 'http://localhost:3000/sisp/callback',
    });

    expect(request.fingerprint).toBe(fingerprint);
  });
});
