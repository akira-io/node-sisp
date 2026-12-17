import { describe, expect, it } from 'vitest';
import {
  type GatewayRequestFields,
  signGatewayRequest,
} from '../../src/application/actions/sign-gateway-request';
import { credentialsFromConfig, resolveConfig } from '../../src/application/config';
import { InvalidTokenCancellationError } from '../../src/domain/errors/exceptions';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';
import { generatePaymentFingerprint } from '../../src/infrastructure/fingerprints/payment-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';

const config = resolveConfig({
  posId: '90051',
  posAutCode: 'TEST_POS_AUT_CODE',
  url: 'https://gateway.vinti4.test/payment',
  baseUrl: 'http://localhost:3000',
  database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  generators: {
    merchantReference: () => 'RGENERATED',
    merchantSession: () => 'SGENERATED',
    timeStamp: () => '2026-12-17 09:00:00',
  },
});

const credentials = credentialsFromConfig(config);

const fields: GatewayRequestFields = {
  merchantRef: 'R20261217090000',
  merchantSession: 'S20261217090000',
  amount: 250.75,
  currency: '132',
  timeStamp: '2026-12-17 09:00:00',
  transactionCode: '1',
  token: '',
  entityCode: '',
  referenceNumber: '',
  locale: 'pt_PT',
  purchaseRequest: '',
  urlMerchantResponse: 'http://localhost:3000/sisp/callback',
};

describe('signGatewayRequest', () => {
  it('signs the given fields with the payment fingerprint of the credentials', () => {
    const request = signGatewayRequest(config, credentials, fields);

    expect(request).toEqual({
      ...fields,
      posID: '90051',
      is3DSec: '0',
      languageMessages: 'EN',
      fingerprintversion: '1',
      fingerprint: generatePaymentFingerprint(computeToken('TEST_POS_AUT_CODE'), {
        amount: 250.75,
        timeStamp: '2026-12-17 09:00:00',
        merchantRef: 'R20261217090000',
        merchantSession: 'S20261217090000',
        posID: '90051',
        currency: '132',
        transactionCode: '1',
      }),
    });
    expect(Object.isFrozen(request)).toBe(true);
  });

  it('fills the identifiers and the timestamp from the configured generators', () => {
    const { merchantRef, merchantSession, timeStamp, ...decided } = fields;

    const request = signGatewayRequest(config, credentials, decided);

    expect(request.merchantRef).toBe('RGENERATED');
    expect(request.merchantSession).toBe('SGENERATED');
    expect(request.timeStamp).toBe('2026-12-17 09:00:00');
  });

  const secret = computeToken('TEST_POS_AUT_CODE');
  const preHashHead =
    '2026-12-17 09:00:00' + '250750' + 'R20261217090000S20261217090000' + '90051' + '132';

  it.each(['6', '2', '3'])('appends the trimmed token to the fingerprint of request %s', (code) => {
    const request = signGatewayRequest(config, credentials, {
      ...fields,
      transactionCode: code,
      token: ' 123456789 ',
    });

    expect(request.fingerprint).toBe(sha512Base64(`${secret}${preHashHead}${code}123456789`));
  });

  it('ends the fingerprint of request 7 with the token', () => {
    const request = signGatewayRequest(config, credentials, {
      ...fields,
      amount: 0,
      transactionCode: '7',
      token: '123456789',
    });

    expect(request.fingerprint).toBe(
      sha512Base64(
        `${secret}2026-12-17 09:00:00` +
          '0' +
          'R20261217090000S20261217090000' +
          '90051' +
          '132' +
          '7123456789',
      ),
    );
  });

  it('signs a purchase without entity code, reference number or token', () => {
    const request = signGatewayRequest(config, credentials, fields);

    expect(request.fingerprint).toBe(
      sha512Base64(
        `${secret}2026-12-17 09:00:00` +
          '250750' +
          'R20261217090000S20261217090000' +
          '90051' +
          '132' +
          '1',
      ),
    );
  });

  it('signs an entity code and a reference number sent with a purchase, as SISP does', () => {
    const request = signGatewayRequest(config, credentials, {
      ...fields,
      entityCode: '00007',
      referenceNumber: '042',
    });

    expect(request.fingerprint).toBe(
      sha512Base64(
        `${secret}2026-12-17 09:00:00` +
          '250750' +
          'R20261217090000S20261217090000' +
          '90051' +
          '132' +
          '1' +
          '7' +
          '42',
      ),
    );
  });

  it('signs a token purchase with the token right after the transaction code', () => {
    const request = signGatewayRequest(config, credentials, {
      ...fields,
      transactionCode: '6',
      token: '123456789',
    });

    expect(request.fingerprint).toBe(
      sha512Base64(
        `${secret}2026-12-17 09:00:00` +
          '250750' +
          'R20261217090000S20261217090000' +
          '90051' +
          '132' +
          '6123456789',
      ),
    );
  });

  it('appends the entity code and the reference number without leading zeros to a service payment', () => {
    const request = signGatewayRequest(config, credentials, {
      ...fields,
      transactionCode: '2',
      entityCode: '00101',
      referenceNumber: '000012345',
    });

    expect(request.entityCode).toBe('00101');
    expect(request.referenceNumber).toBe('000012345');
    expect(request.fingerprint).toBe(
      sha512Base64(
        `${secret}2026-12-17 09:00:00` +
          '250750' +
          'R20261217090000S20261217090000' +
          '90051' +
          '132' +
          '2' +
          '101' +
          '12345',
      ),
    );
  });

  it('appends the entity code and the phone number to a recharge', () => {
    const request = signGatewayRequest(config, credentials, {
      ...fields,
      transactionCode: '3',
      entityCode: '00003',
      referenceNumber: '9912345',
    });

    expect(request.fingerprint).toBe(
      sha512Base64(
        `${secret}2026-12-17 09:00:00` +
          '250750' +
          'R20261217090000S20261217090000' +
          '90051' +
          '132' +
          '3' +
          '3' +
          '9912345',
      ),
    );
  });

  it('signs a service payment with a token as entity code, reference number, then token', () => {
    const request = signGatewayRequest(config, credentials, {
      ...fields,
      transactionCode: '2',
      entityCode: '10001',
      referenceNumber: '001000000',
      token: ' 123456789 ',
    });

    expect(request.fingerprint).toBe(
      sha512Base64(
        `${secret}2026-12-17 09:00:00` +
          '250750' +
          'R20261217090000S20261217090000' +
          '90051' +
          '132' +
          '2' +
          '10001' +
          '1000000' +
          '123456789',
      ),
    );
  });

  it('leaves the fingerprint untouched when the token is blank', () => {
    const request = signGatewayRequest(config, credentials, { ...fields, token: '   ' });

    expect(request.fingerprint).toBe(sha512Base64(`${secret}${preHashHead}1`));
  });

  it('refuses a cancellation request with an amount other than zero', () => {
    const signing = () =>
      signGatewayRequest(config, credentials, {
        ...fields,
        transactionCode: '7',
        token: '123456789',
      });

    expect(signing).toThrow(InvalidTokenCancellationError);
    expect(signing).toThrow(expect.objectContaining({ invalidFields: ['amount'] }));
  });

  it.each([
    0.0004,
    0.001,
    Number.NaN,
  ])('refuses a cancellation request with the amount %d, which is not exactly zero', (amount) => {
    expect(() =>
      signGatewayRequest(config, credentials, {
        ...fields,
        amount,
        transactionCode: '7',
        token: '123456789',
      }),
    ).toThrow(InvalidTokenCancellationError);
  });

  it.each([0, -0])('signs a cancellation request with the amount %d', (amount) => {
    const request = signGatewayRequest(config, credentials, {
      ...fields,
      amount,
      transactionCode: '7',
      token: '123456789',
    });

    expect(request.transactionCode).toBe('7');
  });
});
