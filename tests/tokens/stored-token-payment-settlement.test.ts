import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlacklistedIdentifierError,
  RateLimitExceededError,
  type Sisp,
  StoredTokenLimit,
  StoredTokenLimitExceededError,
} from '../../src';
import { EnsureIpIsNotBlacklisted } from '../../src/application/pipelines/payment/pipes/ensure-ip-is-not-blacklisted';
import type { PaymentPipe } from '../../src/core/contracts/pipes';
import { totalReversal } from '../helpers/reversal';
import {
  createPaymentSisp,
  freezeCapeVerdeClock,
  javaSignedTokenPaymentCallback,
  merchantRequest,
  signedTokenPaymentCallback,
  tokenPayment,
} from '../helpers/stored-token-payment';
import { activeToken } from '../helpers/token-cancellation-callback';
import { ISSUED_TOKEN } from '../helpers/token-enrollment-callback';

let sisp: Sisp;

afterEach(async () => {
  await sisp.destroy();
  vi.useRealTimers();
});

describe('settling a stored token payment', () => {
  beforeEach(async () => {
    freezeCapeVerdeClock();
    ({ sisp } = await createPaymentSisp());
  });

  it('completes the transaction on a verified B and counts it as token usage', async () => {
    const id = await activeToken(sisp);
    const { transaction, paymentRequest } = await sisp.tokens.pay(tokenPayment(id));

    expect(await sisp.storage.transactions.tokenUsage(id)).toEqual({ count: 0, totalCents: 0 });

    await sisp.handlers.handleCallback(signedTokenPaymentCallback(paymentRequest));

    expect(await sisp.models.transactions.findById(transaction.id)).toMatchObject({
      status: 'completed',
      token_id: id,
    });
    expect(await sisp.storage.transactions.tokenUsage(id)).toEqual({
      count: 1,
      totalCents: 2_550,
    });
  });

  it('completes the transaction on a B signed with the formula of the SISP Java example', async () => {
    const id = await activeToken(sisp);
    const { transaction, paymentRequest } = await sisp.tokens.pay(tokenPayment(id));

    await sisp.handlers.handleCallback(javaSignedTokenPaymentCallback(paymentRequest));

    expect(await sisp.models.transactions.findById(transaction.id)).toMatchObject({
      status: 'completed',
      token_id: id,
    });
    expect(await sisp.storage.transactions.tokenUsage(id)).toEqual({
      count: 1,
      totalCents: 2_550,
    });
  });

  it('stores and emits no PAN that the Java formula of B left unsigned', async () => {
    const id = await activeToken(sisp);
    const completed = vi.fn();
    sisp.on('payment:completed', completed);
    const { transaction, paymentRequest } = await sisp.tokens.pay(tokenPayment(id));
    const callback = javaSignedTokenPaymentCallback(paymentRequest);

    await sisp.handlers.handleCallback({
      ...callback,
      body: { ...callback.body, merchantRespPan: '************4242' },
    });
    const attempts = await sisp.models.transactionAttempts.listByTransaction(transaction.id);

    expect(completed).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(attempts)).not.toContain('4242');
    expect(JSON.stringify(completed.mock.calls)).not.toContain('4242');
  });

  it('keeps counting a payment SISP refunded against the number of payments', async () => {
    const id = await activeToken(sisp);
    await sisp.storage.tokens.update(id, { max_transactions: 1 });
    const { transaction, paymentRequest } = await sisp.tokens.pay(tokenPayment(id));
    await sisp.handlers.handleCallback(signedTokenPaymentCallback(paymentRequest));
    const completed = await sisp.models.transactions.findById(transaction.id);

    if (completed === null) {
      throw new Error('Expected the completed token payment.');
    }

    await sisp.refund(completed).full().reason('customer_request').process();
    const outcome = await sisp.handleCallback(
      totalReversal({
        merchantRespMerchantRef: paymentRequest.merchantRef,
        merchantRespMerchantSession: paymentRequest.merchantSession,
        merchantRespPurchaseAmount: String(paymentRequest.amount),
        merchantRespTid: 'TID-TOKENPAY',
      }),
    );

    expect(outcome).toMatchObject({ verified: true, status: 'refunded' });
    expect(await sisp.storage.transactions.tokenUsage(id)).toEqual({
      count: 1,
      totalCents: 2_550,
    });
    await expect(sisp.tokens.pay(tokenPayment(id))).rejects.toMatchObject({
      tokenId: id,
      limit: StoredTokenLimit.MaxTransactions,
    });
  });

  it('refuses the next payment once the completed ones reach the number of payments', async () => {
    const id = await activeToken(sisp);
    await sisp.storage.tokens.update(id, { max_transactions: 1 });
    const { paymentRequest } = await sisp.tokens.pay(tokenPayment(id));

    await sisp.tokens.pay(tokenPayment(id));
    await sisp.handlers.handleCallback(signedTokenPaymentCallback(paymentRequest));

    await expect(sisp.tokens.pay(tokenPayment(id))).rejects.toThrow(
      new StoredTokenLimitExceededError(id, StoredTokenLimit.MaxTransactions),
    );
  });
});

describe('payment preflight of sisp.tokens.pay', () => {
  beforeEach(() => {
    freezeCapeVerdeClock();
  });

  it('refuses a blacklisted client IP when the payment comes with a request', async () => {
    ({ sisp } = await createPaymentSisp());
    const id = await activeToken(sisp);
    await sisp.models.blacklist.add({ type: 'ip', value: '203.0.113.9', reason: 'fraud' });

    await expect(
      sisp.tokens.pay(tokenPayment(id, { request: merchantRequest('203.0.113.9') })),
    ).rejects.toBeInstanceOf(BlacklistedIdentifierError);
    expect(await sisp.models.transactions.list()).toEqual([]);
  });

  it('applies the merchant rate limit when the payment comes with a request', async () => {
    ({ sisp } = await createPaymentSisp({
      rateLimiting: { perMerchant: { enabled: true, limit: 1, windowSeconds: 60 } },
    }));
    const id = await activeToken(sisp);

    await sisp.tokens.pay(tokenPayment(id, { request: merchantRequest() }));

    await expect(
      sisp.tokens.pay(tokenPayment(id, { request: merchantRequest() })),
    ).rejects.toBeInstanceOf(RateLimitExceededError);
  });

  it('records the request metadata without the token', async () => {
    ({ sisp } = await createPaymentSisp());
    const id = await activeToken(sisp);

    const request = {
      ...merchantRequest(),
      body: { plan: 'pro', token: ISSUED_TOKEN, tokenId: id },
    };

    const { transaction } = await sisp.tokens.pay(tokenPayment(id, { request }));
    const metadata = await sisp.storage.requestMetadata.listByTransaction(transaction.id);

    expect(metadata).toMatchObject([
      { ip_address: '203.0.113.9', custom_metadata: { path: '/checkout/subscription' } },
    ]);
    expect(JSON.stringify(metadata)).not.toContain(ISSUED_TOKEN);
    expect(JSON.stringify(metadata)).not.toContain('tokenId');
  });

  it('resolves the client IP of the request with security.clientIp', async () => {
    ({ sisp } = await createPaymentSisp({
      security: { clientIp: () => '198.51.100.4' },
    }));
    const id = await activeToken(sisp);
    await sisp.models.blacklist.add({ type: 'ip', value: '198.51.100.4', reason: 'fraud' });

    await expect(
      sisp.tokens.pay(tokenPayment(id, { request: merchantRequest() })),
    ).rejects.toBeInstanceOf(BlacklistedIdentifierError);
  });

  it('skips the blacklist pipe when the merchant starts the payment', async () => {
    let defaults: PaymentPipe[] = [];
    ({ sisp } = await createPaymentSisp({
      pipelines: {
        payment: (pipes: PaymentPipe[]) => {
          defaults = pipes;

          return pipes;
        },
      },
    }));
    const id = await activeToken(sisp);
    await sisp.tokens.pay(tokenPayment(id));
    const blacklistPipe = defaults.find((pipe) => pipe instanceof EnsureIpIsNotBlacklisted);

    if (blacklistPipe === undefined) {
      throw new Error('Expected the blacklist pipe among the payment pipes.');
    }

    const handle = vi.spyOn(blacklistPipe, 'handle');

    await sisp.tokens.pay(tokenPayment(id));
    expect(handle).not.toHaveBeenCalled();

    await sisp.tokens.pay(tokenPayment(id, { request: merchantRequest() }));
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('skips the preflight and the metadata when the merchant starts the payment', async () => {
    ({ sisp } = await createPaymentSisp({
      rateLimiting: { perMerchant: { enabled: true, limit: 1, windowSeconds: 60 } },
    }));
    const id = await activeToken(sisp);

    const first = await sisp.tokens.pay(tokenPayment(id));
    const second = await sisp.tokens.pay(tokenPayment(id));

    expect(second.transaction.id).not.toBe(first.transaction.id);
    expect(await sisp.storage.requestMetadata.listByTransaction(first.transaction.id)).toEqual([]);
  });
});
