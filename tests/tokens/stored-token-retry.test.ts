import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Sisp, StoredTokenLimit, StoredTokenLimitExceededError } from '../../src';
import { TokenStatus } from '../../src/domain/enums/token-status';
import type { TransactionRecord } from '../../src/domain/records';
import type { HttpRequestInfo } from '../../src/infrastructure/http/request-info';
import type { HttpResult } from '../../src/infrastructure/http/results';
import { UrlSigner } from '../../src/support/signed-url';
import { extractForm } from '../helpers/auto-submit-form';
import { requireKnex } from '../helpers/knex';
import {
  createPaymentSisp,
  freezeCapeVerdeClock,
  tokenPayment,
} from '../helpers/stored-token-payment';
import { activeToken } from '../helpers/token-cancellation-callback';
import { ISSUED_TOKEN } from '../helpers/token-enrollment-callback';
import { retryRequest } from '../helpers/transaction-attempts';

let sisp: Sisp;

beforeEach(async () => {
  let sessions = 0;
  freezeCapeVerdeClock();
  ({ sisp } = await createPaymentSisp({
    generators: {
      merchantSession: () => `SRETRY${String(++sessions).padStart(9, '0')}`,
      timeStamp: () => '2026-12-17 12:00:00',
    },
  }));
});

afterEach(async () => {
  await sisp.destroy();
  vi.useRealTimers();
});

async function failedTokenPayment(tokenId: number): Promise<TransactionRecord> {
  const { transaction } = await sisp.tokens.pay(tokenPayment(tokenId));

  return sisp.models.transactions.update(transaction.id, {
    status: 'failed',
    transaction_id: 'TID-FAILED',
    message_type: '6',
  });
}

function getRetryRequest(signedUrl: string): HttpRequestInfo {
  return { ...retryRequest(signedUrl), method: 'GET' };
}

function formFields(result: HttpResult): Record<string, string> {
  if (result.type !== 'html') {
    throw new Error(`Expected the retry form, got ${result.type}.`);
  }

  return extractForm(result.html).fields;
}

async function retryAvailability(transactionId: number): Promise<unknown> {
  const resultUrl = new UrlSigner('token-callback-app-key').sign(
    '/sisp/callback',
    { transaction: transactionId },
    new Date(Date.now() + 60_000),
  );
  const result = await sisp.handlers.handleCallback({
    ...getRetryRequest(resultUrl),
    path: '/sisp/callback',
  });

  return result.type === 'json' ? result.data : null;
}

describe('retrying a stored token payment', () => {
  it('signs the retried form with the token read from the token store', async () => {
    const id = await activeToken(sisp);
    const failed = await failedTokenPayment(id);

    const result = await sisp.handlers.handleRetryPayment(
      retryRequest(sisp.signedRetryUrl(failed.id)),
    );
    const attempts = await sisp.models.transactionAttempts.listByTransaction(failed.id);
    const retried = await sisp.models.transactions.findById(failed.id);

    expect(formFields(result)).toMatchObject({ token: ISSUED_TOKEN, transactionCode: '6' });
    expect(retried).toMatchObject({ status: 'pending', token_id: id });
    expect(retried?.payload).not.toHaveProperty('token');
    expect(attempts).toHaveLength(2);
    expect(attempts.at(-1)?.payload).not.toHaveProperty('token');
  });

  it('renders the token form again on GET without touching the transaction', async () => {
    const id = await activeToken(sisp);
    const failed = await failedTokenPayment(id);

    const result = await sisp.handlers.handleRetryPayment(
      getRetryRequest(sisp.signedRetryUrl(failed.id)),
    );

    expect(formFields(result)).toMatchObject({ token: ISSUED_TOKEN });
    expect(await sisp.models.transactions.findById(failed.id)).toMatchObject({ status: 'failed' });
  });

  it.each([
    'POST',
    'GET',
  ])('refuses a %s retry once the token was cancelled meanwhile', async (method) => {
    const id = await activeToken(sisp);
    const failed = await failedTokenPayment(id);
    await sisp.storage.tokens.update(id, { status: TokenStatus.Cancelled });

    const result = await sisp.handlers.handleRetryPayment({
      ...retryRequest(sisp.signedRetryUrl(failed.id)),
      method,
    });

    expect(result).toEqual({
      type: 'json',
      status: 409,
      data: { message: 'The token is not available for this operation.' },
    });
    expect(await sisp.models.transactions.findById(failed.id)).toMatchObject({ status: 'failed' });
    expect(await sisp.models.transactionAttempts.listByTransaction(failed.id)).toHaveLength(1);
  });

  it('refuses a retry once the token reached its number of payments meanwhile', async () => {
    const id = await activeToken(sisp);
    const failed = await failedTokenPayment(id);
    const { transaction: other } = await sisp.tokens.pay(tokenPayment(id));
    await sisp.models.transactions.update(other.id, { status: 'completed' });
    await sisp.storage.tokens.update(id, { max_transactions: 1 });

    const result = await sisp.handlers.handleRetryPayment(
      retryRequest(sisp.signedRetryUrl(failed.id)),
    );

    expect(result).toMatchObject({ type: 'json', status: 409 });
    expect(await sisp.models.transactions.findById(failed.id)).toMatchObject({ status: 'failed' });
  });

  it('refuses a retry of a token of another point of sale than the configured one', async () => {
    const id = await activeToken(sisp);
    const failed = await failedTokenPayment(id);
    await requireKnex(sisp)(sisp.config.tables.tokens).where('id', id).update({ pos_id: '70001' });

    const result = await sisp.handlers.handleRetryPayment(
      retryRequest(sisp.signedRetryUrl(failed.id)),
    );

    expect(result).toEqual({
      type: 'json',
      status: 409,
      data: { message: 'The token is not available for this operation.' },
    });
    expect(await retryAvailability(failed.id)).toMatchObject({ allowRetry: false, retryUrl: null });
  });

  it.each([
    ['its maximum total amount', { max_amount_cents: 4_000 }, StoredTokenLimit.MaxAmount, true],
    ['its minimum amount', { minimum_amount_cents: 3_000 }, StoredTokenLimit.MinimumAmount, false],
  ])('refuses a retry that would break %s', async (_case, changes, limit, payOther) => {
    const id = await activeToken(sisp);
    const failed = await failedTokenPayment(id);

    if (payOther) {
      const { transaction: other } = await sisp.tokens.pay(tokenPayment(id));
      await sisp.models.transactions.update(other.id, { status: 'completed' });
    }

    await sisp.storage.tokens.update(id, changes);

    const result = await sisp.handlers.handleRetryPayment(
      retryRequest(sisp.signedRetryUrl(failed.id)),
    );

    expect(result).toEqual({
      type: 'json',
      status: 409,
      data: { message: new StoredTokenLimitExceededError(id, limit).message },
    });
    expect(await retryAvailability(failed.id)).toMatchObject({ allowRetry: false });
  });

  it('offers no retry URL once the token was cancelled', async () => {
    const id = await activeToken(sisp);
    const failed = await failedTokenPayment(id);
    await sisp.storage.tokens.update(id, { status: TokenStatus.Cancelled });

    expect(await retryAvailability(failed.id)).toMatchObject({
      allowRetry: false,
      retryUrl: null,
    });
  });

  it('offers a retry URL while the token is usable', async () => {
    const id = await activeToken(sisp);
    const failed = await failedTokenPayment(id);

    expect(await retryAvailability(failed.id)).toMatchObject({
      allowRetry: true,
      retryUrl: expect.stringContaining('/sisp/retry-payment?'),
    });
  });

  it('offers no retry URL once the token is no longer usable', async () => {
    const id = await activeToken(sisp);
    const failed = await failedTokenPayment(id);
    await sisp.storage.tokens.update(id, { limit_date: '2026-12-16' });

    expect(await retryAvailability(failed.id)).toMatchObject({
      allowRetry: false,
      retryUrl: null,
    });
  });
});
