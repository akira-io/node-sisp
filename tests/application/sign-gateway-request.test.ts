import { describe, expect, it } from 'vitest';
import { BuildRequestPayloadAction } from '../../src/application/actions/build-request-payload';
import {
  type GatewayRequestFields,
  signGatewayRequest,
} from '../../src/application/actions/sign-gateway-request';
import { credentialsFromConfig, resolveConfig } from '../../src/application/config';
import { StaticCredentialsResolver } from '../../src/core/contracts/credentials-resolver';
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

  it('produces the same request the payment builder signs', () => {
    const built = new BuildRequestPayloadAction(
      config,
      new StaticCredentialsResolver(credentials),
    ).handle({
      amount: 250.75,
      merchantRef: 'R20261217090000',
      merchantSession: 'S20261217090000',
      timeStamp: '2026-12-17 09:00:00',
    });

    expect(signGatewayRequest(config, credentials, fields)).toEqual(built);
  });
});
