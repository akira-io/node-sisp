import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Sisp, SispError, StoredTokenUnavailableError } from '../../src';
import { ResolveRetryTokenAction } from '../../src/application/actions/resolve-retry-token';
import { credentialsFromConfig } from '../../src/application/config';
import { TokenVault } from '../../src/application/tokens/token-vault';
import { StaticCredentialsResolver } from '../../src/core/contracts/credentials-resolver';
import type { SispStorageTx, TransactionRepository } from '../../src/core/contracts/storage';
import type { TransactionRecord } from '../../src/domain/records';
import {
  createPaymentSisp,
  freezeCapeVerdeClock,
  tokenPayment,
} from '../helpers/stored-token-payment';
import { activeToken } from '../helpers/token-cancellation-callback';
import { retryRequest } from '../helpers/transaction-attempts';

let sisp: Sisp;

beforeEach(async () => {
  freezeCapeVerdeClock();
  ({ sisp } = await createPaymentSisp());
});

afterEach(async () => {
  await sisp.destroy();
  vi.useRealTimers();
});

function transactionsIgnoringTokenId(transactions: TransactionRepository): TransactionRepository {
  return new Proxy(transactions, {
    get: (target, property, receiver) =>
      property === 'create'
        ? (data: Parameters<typeof target.create>[0]) => target.create({ ...data, tokenId: null })
        : Reflect.get(target, property, receiver),
  });
}

function ignoreTokenIdOnCreate(): void {
  const storage = sisp.storage;
  const transaction = storage.transaction.bind(storage);

  storage.transaction = (work) =>
    transaction((tx) =>
      work(
        new Proxy(tx, {
          get: (target, property, receiver) =>
            property === 'transactions'
              ? transactionsIgnoringTokenId(target.transactions)
              : Reflect.get(target, property, receiver),
        }) as SispStorageTx,
      ),
    );
}

describe('a storage adapter that loses token_id', () => {
  it('makes sisp.tokens.pay fail before any payment is stored', async () => {
    const id = await activeToken(sisp);
    ignoreTokenIdOnCreate();

    const payment = sisp.tokens.pay(tokenPayment(id));

    await expect(payment).rejects.toBeInstanceOf(SispError);
    await expect(payment).rejects.toThrow('did not store the token_id');
    expect(await sisp.models.transactions.list()).toEqual([]);
  });
});

describe('a tokenized row that lost both its token and its token_id', () => {
  async function failedOrphanPayment() {
    const created = await sisp.models.transactions.create({
      merchantRef: 'RORPHAN0000001',
      merchantSession: 'SORPHAN0000001',
      amount: 1500,
      transactionCode: '6',
      tokenized: true,
      payload: { merchantRef: 'RORPHAN0000001' },
    });

    return sisp.models.transactions.update(created.id, { status: 'failed' });
  }

  it.each([
    'POST',
    'GET',
  ])('refuses a %s retry instead of signing it without a token', async (method) => {
    const failed = await failedOrphanPayment();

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
  });

  it.each([
    ['refuses', true, false],
    ['still signs a card payment without a token for', false, true],
  ])('%s a row whose adapter left token_id undefined', async (_case, tokenized, usable) => {
    const action = new ResolveRetryTokenAction(
      sisp.storage,
      new StaticCredentialsResolver(credentialsFromConfig(sisp.config)),
      () => new TokenVault(sisp.storage.tokenCrypto()),
    );
    const row = {
      token_id: undefined,
      tokenized,
      amount_cents: 150_000,
      payload: {},
    } as unknown as TransactionRecord;

    expect(await action.isUsable(row)).toBe(usable);

    if (usable) {
      await expect(action.handle(row)).resolves.toBe('');
    } else {
      await expect(action.handle(row)).rejects.toBeInstanceOf(StoredTokenUnavailableError);
    }
  });
});
