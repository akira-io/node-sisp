import { afterEach, describe, expect, it } from 'vitest';
import {
  InvalidTokenEnrollmentError,
  TokenEncryptionKeyMissingError,
  TokenStatus,
} from '../../src';
import type { SispConfig } from '../../src/application/config';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { DEFAULT_MAX_PAYMENT_AMOUNT } from '../../src/domain/policies/payment-validation';
import { generatePaymentFingerprint } from '../../src/infrastructure/fingerprints/payment-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';

let sisp: Sisp | undefined;

async function sispWith(overrides: Partial<SispConfig> = {}): Promise<Sisp> {
  sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'token-enrollment-app-key',
    baseUrl: 'https://shop.test',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    generators: {
      merchantReference: () => 'RTOKEN000000001',
      merchantSession: () => 'STOKEN000000001',
      timeStamp: () => '2026-12-17 10:00:00',
    },
    ...overrides,
  });

  return sisp;
}

afterEach(async () => {
  await sisp?.destroy();
  sisp = undefined;
});

describe('sisp.tokens.enroll', () => {
  it('signs a vinti4 token request for the minimum amount', async () => {
    const instance = await sispWith();

    const request = await instance.tokens.enroll({
      ownerReference: 'customer-42',
      minimumAmount: '150.50',
    });

    expect(request.transactionCode).toBe('5');
    expect(request.amount).toBe(150.5);
    expect(request.urlMerchantResponse).toBe('https://shop.test/sisp/tokens/callback');
    expect(request.token).toBe('');
    expect(request.purchaseRequest).toBe('');
    expect(request.posID).toBe('90051');
  });

  it('fingerprints the request as a payment with transaction code 5 and no token', async () => {
    const instance = await sispWith();

    const request = await instance.tokens.enroll({
      ownerReference: 'customer-42',
      minimumAmount: 1,
    });

    expect(request.fingerprint).toBe(
      generatePaymentFingerprint(computeToken('TEST_POS_AUT_CODE'), {
        amount: 1,
        timeStamp: '2026-12-17 10:00:00',
        merchantRef: 'RTOKEN000000001',
        merchantSession: 'STOKEN000000001',
        posID: '90051',
        currency: '132',
        transactionCode: '5',
      }),
    );
  });

  it('ignores the payment callback url of the credentials', async () => {
    const instance = await sispWith({ urlMerchantResponse: 'https://shop.test/payments/done' });

    const request = await instance.tokens.enroll({
      ownerReference: 'customer-42',
      minimumAmount: 1,
    });

    expect(request.urlMerchantResponse).toBe('https://shop.test/sisp/tokens/callback');
  });

  it('leaves the 3-D Secure purchase request empty', async () => {
    const instance = await sispWith({ is3DSec: '1' });

    const request = await instance.tokens.enroll({
      ownerReference: 'customer-42',
      minimumAmount: 1,
    });

    expect(request.is3DSec).toBe('1');
    expect(request.purchaseRequest).toBe('');
  });

  it('stores a pending token row bound to the signed request', async () => {
    const instance = await sispWith();

    await instance.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: 150.5 });

    const [row] = await instance.storage.tokens.listByOwner('90051', 'customer-42');

    expect(row).toMatchObject({
      pos_id: '90051',
      owner_reference: 'customer-42',
      minimum_amount_cents: 15050,
      status: TokenStatus.Pending,
      enrollment_merchant_ref: 'RTOKEN000000001',
      enrollment_merchant_session: 'STOKEN000000001',
      token: null,
      token_hash: null,
    });
  });

  it('refuses to start without an appKey and stores nothing', async () => {
    const instance = await sispWith({ appKey: undefined });

    await expect(
      instance.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: 1 }),
    ).rejects.toThrow(TokenEncryptionKeyMissingError);
    expect(await instance.storage.tokens.listByOwner('90051', 'customer-42')).toEqual([]);
  });

  it.each([
    [{ ownerReference: '', minimumAmount: 1 }, ['ownerReference']],
    [{ ownerReference: '   ', minimumAmount: 1 }, ['ownerReference']],
    [{ ownerReference: 'x'.repeat(256), minimumAmount: 1 }, ['ownerReference']],
    [{ ownerReference: 'customer-42', minimumAmount: 0 }, ['minimumAmount']],
    [{ ownerReference: 'customer-42', minimumAmount: '-5' }, ['minimumAmount']],
    [{ ownerReference: 'customer-42', minimumAmount: '0.004' }, ['minimumAmount']],
    [{ ownerReference: 'customer-42', minimumAmount: '1,50' }, ['minimumAmount']],
    [{ ownerReference: '', minimumAmount: 'abc' }, ['ownerReference', 'minimumAmount']],
    [{ ownerReference: 'customer-42', minimumAmount: '10000000000000' }, ['minimumAmount']],
    [
      { ownerReference: 'customer-42', minimumAmount: DEFAULT_MAX_PAYMENT_AMOUNT + 0.01 },
      ['minimumAmount'],
    ],
  ])('rejects %o naming the invalid fields', async (input, invalidFields) => {
    const instance = await sispWith();

    const enrolling = instance.tokens.enroll(input);

    await expect(enrolling).rejects.toBeInstanceOf(InvalidTokenEnrollmentError);
    await expect(enrolling).rejects.toMatchObject({ invalidFields });
    expect(await instance.storage.tokens.listByOwner('90051', input.ownerReference)).toEqual([]);
  });

  it('accepts a minimum amount equal to the configured payment maximum', async () => {
    const instance = await sispWith({ paymentValidation: { maxAmount: 500 } });

    const request = await instance.tokens.enroll({
      ownerReference: 'customer-42',
      minimumAmount: 500,
    });

    expect(request.amount).toBe(500);
    await expect(
      instance.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: '500.01' }),
    ).rejects.toMatchObject({ invalidFields: ['minimumAmount'] });
  });

  it('accepts an owner reference of exactly 255 characters', async () => {
    const instance = await sispWith();
    const ownerReference = 'x'.repeat(255);

    await instance.tokens.enroll({ ownerReference, minimumAmount: 1 });

    expect(await instance.storage.tokens.listByOwner('90051', ownerReference)).toHaveLength(1);
  });
});
