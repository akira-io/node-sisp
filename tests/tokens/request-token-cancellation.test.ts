import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  StoredTokenUnavailableError,
  TokenEncryptionKeyMissingError,
  TokenEnrollmentCredentialsError,
} from '../../src';
import type { Sisp } from '../../src/application/sisp';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { generatePaymentFingerprint } from '../../src/infrastructure/fingerprints/payment-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import { activeToken } from '../helpers/token-cancellation-callback';
import {
  createTokenSisp,
  ISSUED_TOKEN,
  TOKEN_POS_AUT_CODE,
  TOKEN_POS_ID,
} from '../helpers/token-enrollment-callback';

let sisp: Sisp;
let references: number;

beforeEach(async () => {
  references = 0;
  sisp = await createTokenSisp({
    generators: {
      merchantReference: () => `RCANCEL${String(++references).padStart(8, '0')}`,
      merchantSession: () => `SCANCEL${String(references).padStart(8, '0')}`,
      timeStamp: () => '2026-12-17 11:00:00',
    },
  });
});

afterEach(async () => {
  await sisp.destroy();
});

describe('sisp.tokens.cancel', () => {
  it('signs a request 7 for an amount of 0 with the stored token', async () => {
    const id = await activeToken(sisp);

    const request = await sisp.tokens.cancel(id, 'customer-42');

    expect(request).toMatchObject({
      transactionCode: '7',
      amount: 0,
      token: ISSUED_TOKEN,
      purchaseRequest: '',
      posID: TOKEN_POS_ID,
      urlMerchantResponse: 'https://shop.test/sisp/tokens/callback',
    });
  });

  it('ends the request fingerprint with the token', async () => {
    const id = await activeToken(sisp);

    const request = await sisp.tokens.cancel(id, 'customer-42');

    expect(request.fingerprint).toBe(
      generatePaymentFingerprint(computeToken(TOKEN_POS_AUT_CODE), {
        amount: 0,
        timeStamp: '2026-12-17 11:00:00',
        merchantRef: request.merchantRef,
        merchantSession: request.merchantSession,
        posID: TOKEN_POS_ID,
        currency: request.currency,
        transactionCode: '7',
        token: ISSUED_TOKEN,
      }),
    );
  });

  it('moves the row to cancelling and records the cancellation identifiers', async () => {
    const id = await activeToken(sisp);

    const request = await sisp.tokens.cancel(id, 'customer-42');

    expect(await sisp.storage.tokens.findById(id)).toMatchObject({
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: request.merchantRef,
      cancellation_merchant_session: request.merchantSession,
    });
    expect(
      await sisp.storage.tokens.findByCancellationRequest(
        request.merchantRef,
        request.merchantSession,
      ),
    ).toMatchObject({ id });
  });

  it('refuses a token that does not exist', async () => {
    await expect(sisp.tokens.cancel(999, 'customer-42')).rejects.toBeInstanceOf(
      StoredTokenUnavailableError,
    );
    await expect(sisp.tokens.cancel(999, 'customer-42')).rejects.toThrow(
      'The token is not available for this operation.',
    );
    expect(references).toBe(0);
  });

  it.each([
    TokenStatus.Pending,
    TokenStatus.Failed,
    TokenStatus.Cancelling,
    TokenStatus.Cancelled,
  ])('refuses a %s token without signing or writing', async (status) => {
    const id = await activeToken(sisp);
    const stored = await sisp.storage.tokens.update(id, { status });
    const signedBefore = references;

    await expect(sisp.tokens.cancel(id, 'customer-42')).rejects.toBeInstanceOf(
      StoredTokenUnavailableError,
    );
    expect(references).toBe(signedBefore);
    expect(await sisp.storage.tokens.findById(id)).toEqual(stored);
  });

  it('refuses a token of another point of sale without signing or writing', async () => {
    const foreign = await sisp.storage.tokens.create({
      pos_id: '70001',
      owner_reference: 'customer-7',
      minimum_amount_cents: 100,
      status: TokenStatus.Active,
      enrollment_merchant_ref: 'RFOREIGN',
      enrollment_merchant_session: 'SFOREIGN',
      token: 'sisp.v2:foreign',
      token_hash: 'f'.repeat(64),
    });

    await expect(sisp.tokens.cancel(foreign.id, 'customer-7')).rejects.toBeInstanceOf(
      StoredTokenUnavailableError,
    );
    expect(references).toBe(0);
    expect(await sisp.storage.tokens.findById(foreign.id)).toEqual(foreign);
  });

  it('accepts the owner reference with surrounding spaces', async () => {
    const id = await activeToken(sisp);

    const request = await sisp.tokens.cancel(id, '  customer-42  ');

    expect(request.transactionCode).toBe('7');
  });

  it.each([
    'customer-7',
    '',
    '   ',
  ])('refuses the owner reference %j without signing or writing', async (ownerReference) => {
    const id = await activeToken(sisp);
    const stored = await sisp.storage.tokens.findById(id);
    const signedBefore = references;

    await expect(sisp.tokens.cancel(id, ownerReference)).rejects.toBeInstanceOf(
      StoredTokenUnavailableError,
    );
    expect(references).toBe(signedBefore);
    expect(await sisp.storage.tokens.findById(id)).toEqual(stored);
  });

  it('refuses to cancel twice while the first cancellation is pending', async () => {
    const id = await activeToken(sisp);
    await sisp.tokens.cancel(id, 'customer-42');

    await expect(sisp.tokens.cancel(id, 'customer-42')).rejects.toBeInstanceOf(
      StoredTokenUnavailableError,
    );
  });

  it('signs only one of two concurrent cancellations of the same token', async () => {
    const id = await activeToken(sisp);

    const results = await Promise.allSettled([
      sisp.tokens.cancel(id, 'customer-42'),
      sisp.tokens.cancel(id, 'customer-42'),
    ]);
    const signed = results.filter((result) => result.status === 'fulfilled');
    const refused = results.filter((result) => result.status === 'rejected');

    expect(signed).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(refused[0]?.reason).toBeInstanceOf(StoredTokenUnavailableError);
    expect(await sisp.storage.tokens.findById(id)).toMatchObject({
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: signed[0]?.value.merchantRef,
      cancellation_merchant_session: signed[0]?.value.merchantSession,
    });
  });

  it('refuses credentials other than the defaults', async () => {
    const id = await activeToken(sisp);
    const scoped = sisp.forCredentials({ posId: '70001', posAutCode: 'MERCHANT_TWO_CODE' });

    await expect(scoped.tokens.cancel(id, 'customer-42')).rejects.toBeInstanceOf(
      TokenEnrollmentCredentialsError,
    );
    expect((await sisp.storage.tokens.findById(id))?.status).toBe(TokenStatus.Active);
  });
});

describe('sisp.tokens.cancel without a current encryption key', () => {
  it('throws before signing or writing anything', async () => {
    const keyless = await createTokenSisp({ appKey: undefined });

    try {
      const stored = await keyless.storage.tokens.create({
        pos_id: TOKEN_POS_ID,
        owner_reference: 'customer-42',
        minimum_amount_cents: 100,
        status: TokenStatus.Active,
        enrollment_merchant_ref: 'RKEYLESS',
        enrollment_merchant_session: 'SKEYLESS',
        token: 'sisp.v2:sealed',
        token_hash: 'a'.repeat(64),
      });

      await expect(keyless.tokens.cancel(stored.id, 'customer-42')).rejects.toBeInstanceOf(
        TokenEncryptionKeyMissingError,
      );
      expect(await keyless.storage.tokens.findById(stored.id)).toEqual(stored);
    } finally {
      await keyless.destroy();
    }
  });
});

describe('sisp.tokens.cancel of an unknown id without a current encryption key', () => {
  it('reports the missing key rather than the missing token', async () => {
    const keyless = await createTokenSisp({ appKey: undefined });

    try {
      await expect(keyless.tokens.cancel(999, 'customer-42')).rejects.toBeInstanceOf(
        TokenEncryptionKeyMissingError,
      );
    } finally {
      await keyless.destroy();
    }
  });
});
