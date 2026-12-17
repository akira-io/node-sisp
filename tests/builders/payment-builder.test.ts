import { describe, expect, it } from 'vitest';
import { BuildRequestPayloadAction } from '../../src/application/actions/build-request-payload';
import { PaymentBuilder } from '../../src/application/builders/payment-builder';
import {
  credentialsFromConfig,
  resolveConfig,
  type SispConfig,
} from '../../src/application/config';
import { StaticCredentialsResolver } from '../../src/core/contracts/credentials-resolver';
import {
  InvalidServicePaymentReferenceError,
  MissingThreeDSecureDataError,
} from '../../src/domain/errors/exceptions';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';
import { generatePaymentFingerprint } from '../../src/infrastructure/fingerprints/payment-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';

function builderFor(overrides: Partial<SispConfig> = {}) {
  const config = resolveConfig({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    url: 'https://gateway.vinti4.test/payment',
    baseUrl: 'http://localhost:3000',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    ...overrides,
  });

  return new PaymentBuilder(
    new BuildRequestPayloadAction(
      config,
      new StaticCredentialsResolver(credentialsFromConfig(config)),
    ),
  );
}

describe('PaymentBuilder', () => {
  it('builds a signed payment request with explicit values', () => {
    const request = builderFor()
      .amount(1500.5)
      .merchantRef('R20260612100000')
      .merchantSession('S20260612100000')
      .timeStamp('2026-06-12 10:00:00')
      .currency('132')
      .transactionCode('1')
      .build();

    expect(request.posID).toBe('90051');
    expect(request.urlMerchantResponse).toBe('http://localhost:3000/sisp/callback');
    expect(request.languageMessages).toBe('EN');
    expect(request.fingerprintversion).toBe('1');
    expect(request.is3DSec).toBe('0');
    expect(request.purchaseRequest).toBe('');
    expect(request.fingerprint).toBe(
      generatePaymentFingerprint(computeToken('TEST_POS_AUT_CODE'), {
        amount: 1500.5,
        timeStamp: '2026-06-12 10:00:00',
        merchantRef: 'R20260612100000',
        merchantSession: 'S20260612100000',
        posID: '90051',
        currency: '132',
        transactionCode: '1',
      }),
    );
  });

  it('fills refs, session, and timestamp from the configured generators', () => {
    const request = builderFor().amount(100).build();

    expect(request.merchantRef).toMatch(/^R[0-9a-z]{14}$/);
    expect(request.merchantSession).toMatch(/^S[0-9a-z]{14}$/);
    expect(request.timeStamp).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(request.transactionCode).toBe('1');
    expect(request.currency).toBe('132');
    expect(request.locale).toBe('pt_PT');
  });

  it.each(['', '   '])('signs a blank currency %j as the point of sale currency', (currency) => {
    const request = builderFor({ currency: '978' })
      .amount(100)
      .merchantRef('R1')
      .merchantSession('S1')
      .timeStamp('2026-06-12 10:00:00')
      .currency(currency)
      .build();

    expect(request.currency).toBe('978');
    expect(request.fingerprint).toBe(
      generatePaymentFingerprint(computeToken('TEST_POS_AUT_CODE'), {
        amount: 100,
        timeStamp: '2026-06-12 10:00:00',
        merchantRef: 'R1',
        merchantSession: 'S1',
        posID: '90051',
        currency: '978',
        transactionCode: '1',
      }),
    );
  });

  it('signs a numeric currency from an untyped caller as text', () => {
    const request = builderFor()
      .amount(100)
      .currency(978 as unknown as string)
      .build();

    expect(request.currency).toBe('978');
  });

  it('honors an explicit urlMerchantResponse', () => {
    const request = builderFor({ urlMerchantResponse: 'https://app.test/webhook' })
      .amount(100)
      .build();

    expect(request.urlMerchantResponse).toBe('https://app.test/webhook');
  });

  it.each(['5', '7'])('does not sign unsupported token lifecycle code %s', (code) => {
    expect(() => builderFor().amount(100).transactionCode(code).build()).toThrow(
      'Token enrollment and cancellation are not supported by payment requests.',
    );
    expect(() => builderFor({ transactionCode: code }).amount(100).build()).toThrow(
      'transactionCode 5 and 7 are token operations; configure 1, 2, 3 or 6 and use sisp.tokens.',
    );
  });

  it('refuses to sign a service payment without its entity code and reference', () => {
    const build = () => builderFor({ transactionCode: '2' }).amount(100).build();

    expect(build).toThrow(InvalidServicePaymentReferenceError);
    expect(build).toThrow(
      'Service payments require a 5-digit entityCode and a 9-digit referenceNumber. Invalid fields: entityCode, referenceNumber.',
    );
  });

  it('names only the service payment field that is malformed', () => {
    expect(() =>
      builderFor()
        .amount(100)
        .transactionCode('2')
        .entityCode('01001')
        .referenceNumber('12345678')
        .build(),
    ).toThrow('Invalid fields: referenceNumber.');
  });

  it('refuses to sign a recharge whose phone number is longer than the protocol field', () => {
    const build = () =>
      builderFor({ transactionCode: '3' })
        .amount(100)
        .entityCode('00003')
        .referenceNumber('9912345678')
        .build();

    expect(build).toThrow(InvalidServicePaymentReferenceError);
    expect(build).toThrow(
      'Recharges accept an entityCode of at most 5 digits and a referenceNumber of at most 9 digits. Invalid fields: referenceNumber.',
    );
  });

  it.each([
    '9912345',
    '991234567',
  ])('signs a recharge with the phone number %s as given', (phone) => {
    const request = builderFor({ transactionCode: '3' })
      .amount(100)
      .entityCode('00003')
      .referenceNumber(phone)
      .build();

    expect(request.entityCode).toBe('00003');
    expect(request.referenceNumber).toBe(phone);
  });

  it('signs a service payment that carries both references', () => {
    const request = builderFor({ transactionCode: '2' })
      .amount(100)
      .entityCode('01001')
      .referenceNumber('000000123')
      .build();

    expect(request.transactionCode).toBe('2');
    expect(request.entityCode).toBe('01001');
    expect(request.referenceNumber).toBe('000000123');
  });

  it('signs the references of a service payment into its fingerprint', () => {
    const request = builderFor({ transactionCode: '2' })
      .amount(100)
      .merchantRef('R20260612100000')
      .merchantSession('S20260612100000')
      .timeStamp('2026-06-12 10:00:00')
      .currency('132')
      .entityCode('01001')
      .referenceNumber('000000123')
      .build();

    expect(request.fingerprint).toBe(
      sha512Base64(
        `${computeToken('TEST_POS_AUT_CODE')}2026-06-12 10:00:00` +
          '100000' +
          'R20260612100000S20260612100000' +
          '90051' +
          '132' +
          '2' +
          '1001' +
          '123',
      ),
    );
  });

  it('signs a purchase without service payment references', () => {
    const request = builderFor().amount(100).transactionCode('1').build();

    expect(request.entityCode).toBe('');
    expect(request.referenceNumber).toBe('');
  });

  it('requires an amount greater than zero', () => {
    expect(() => builderFor().build()).toThrow('A payment amount greater than zero is required.');
    expect(() => builderFor().amount(0).build()).toThrow(
      'A payment amount greater than zero is required.',
    );
  });

  it('requires full customer data for 3-D Secure payments', () => {
    expect(() => builderFor({ is3DSec: '1' }).amount(100).customerEmail('a@b.cv').build()).toThrow(
      MissingThreeDSecureDataError,
    );
  });

  it('rejects unsupported billing countries for 3-D Secure payments', () => {
    expect(() =>
      builderFor({ is3DSec: '1' })
        .amount(100)
        .customerEmail('a@b.cv')
        .customerCountry('ZZ')
        .customerCity('Praia')
        .customerAddress('Rua 1')
        .customerPostalCode('7600')
        .customerPhone('9911223')
        .build(),
    ).toThrow('Unsupported 3-D Secure billing country: ZZ.');
  });

  it('builds the base64 purchaseRequest for 3-D Secure payments', () => {
    const request = builderFor({ is3DSec: '1' })
      .amount(100)
      .customerEmail('a@b.cv')
      .customerCountry('CV')
      .customerCity('Praia')
      .customerAddress('Rua 1')
      .customerPostalCode('7600')
      .customerPhone('9911223')
      .build();

    const decoded = JSON.parse(Buffer.from(request.purchaseRequest, 'base64').toString('utf8'));

    expect(decoded.email).toBe('a@b.cv');
    expect(decoded.billAddrCountry).toBe('132');
    expect(decoded.billAddrCity).toBe('Praia');
    expect(decoded.mobilePhone).toEqual({ cc: '238', subscriber: '9911223' });
    expect(decoded.acctID).toBe('x');
    expect(decoded.acctInfo.chAccDate).toMatch(/^\d{8}$/);
  });
});
