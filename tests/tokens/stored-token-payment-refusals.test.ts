import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  InvalidStoredTokenPaymentError,
  type Sisp,
  StoredTokenLimit,
  StoredTokenLimitExceededError,
  StoredTokenUnavailableError,
  TokenCredentialsError,
  TokenEncryptionKeyMissingError,
} from '../../src';
import type { StoredTokenPaymentInput } from '../../src/application/actions/pay-with-stored-token';
import { TokenStatus } from '../../src/domain/enums/token-status';
import type { TokenChanges } from '../../src/domain/storage-types';
import {
  createPaymentSisp,
  freezeCapeVerdeClock,
  tokenPayment,
} from '../helpers/stored-token-payment';
import { activeToken } from '../helpers/token-cancellation-callback';
import { createTokenSisp } from '../helpers/token-enrollment-callback';

let sisp: Sisp;
let signed: () => number;

beforeEach(async () => {
  freezeCapeVerdeClock('2026-12-18T00:30:00Z');
  ({ sisp, signed } = await createPaymentSisp());
});

afterEach(async () => {
  await sisp.destroy();
  vi.useRealTimers();
});

async function expectRefusedWithoutWriting(
  id: number,
  input: StoredTokenPaymentInput,
  expected: StoredTokenUnavailableError | StoredTokenLimitExceededError,
): Promise<void> {
  const signedBefore = signed();
  const token = await sisp.storage.tokens.findById(id);
  const transactionsBefore = await sisp.models.transactions.list();
  const refusal = sisp.tokens.pay(input);

  await expect(refusal).rejects.toBeInstanceOf(expected.constructor);
  await expect(refusal).rejects.toMatchObject({ ...expected, message: expected.message });
  expect(signed()).toBe(signedBefore);
  expect(await sisp.models.transactions.list()).toEqual(transactionsBefore);
  expect(await sisp.storage.tokens.findById(id)).toEqual(token);
}

async function tokenWith(changes: TokenChanges): Promise<number> {
  const id = await activeToken(sisp);

  await sisp.storage.tokens.update(id, changes);

  return id;
}

async function completedPayment(tokenId: number, amount: number): Promise<void> {
  const created = await sisp.models.transactions.create({
    merchantRef: `RUSED${String(amount).padStart(10, '0')}`,
    merchantSession: `SUSED${String(amount).padStart(10, '0')}`,
    amount,
    transactionCode: '6',
    tokenized: true,
    tokenId,
  });

  await sisp.models.transactions.update(created.id, { status: 'completed' });
}

describe('sisp.tokens.pay refusals', () => {
  it('refuses a token whose limit date was yesterday in Cape Verde', async () => {
    const id = await tokenWith({ limit_date: '2026-12-16' });

    await expectRefusedWithoutWriting(
      id,
      tokenPayment(id),
      new StoredTokenLimitExceededError(id, StoredTokenLimit.LimitDate),
    );
  });

  it('still accepts a token whose limit date is today in Cape Verde', async () => {
    const id = await tokenWith({ limit_date: '2026-12-17' });

    const { transaction } = await sisp.tokens.pay(tokenPayment(id));

    expect(transaction.token_id).toBe(id);
  });

  it('refuses a token that reached its number of payments', async () => {
    const id = await tokenWith({ max_transactions: 1 });

    await completedPayment(id, 10);

    await expectRefusedWithoutWriting(
      id,
      tokenPayment(id),
      new StoredTokenLimitExceededError(id, StoredTokenLimit.MaxTransactions),
    );
  });

  it('refuses a payment that would pass the total amount of the token', async () => {
    const id = await tokenWith({ max_amount_cents: 5_000 });

    await completedPayment(id, 30);

    await expectRefusedWithoutWriting(
      id,
      tokenPayment(id),
      new StoredTokenLimitExceededError(id, StoredTokenLimit.MaxAmount),
    );
  });

  it('refuses a payment below the minimum amount of the token', async () => {
    const id = await tokenWith({ minimum_amount_cents: 3_000 });

    await expectRefusedWithoutWriting(
      id,
      tokenPayment(id),
      new StoredTokenLimitExceededError(id, StoredTokenLimit.MinimumAmount),
    );
  });

  it.each([
    TokenStatus.Cancelled,
    TokenStatus.Cancelling,
    TokenStatus.Pending,
    TokenStatus.Failed,
  ])('refuses a %s token as unavailable', async (status) => {
    const id = await tokenWith({ status });

    await expectRefusedWithoutWriting(id, tokenPayment(id), new StoredTokenUnavailableError(id));
  });

  it('refuses a token of another owner as unavailable', async () => {
    const id = await activeToken(sisp);

    await expectRefusedWithoutWriting(
      id,
      tokenPayment(id, { ownerReference: 'customer-7' }),
      new StoredTokenUnavailableError(id),
    );
  });

  it('refuses a token of another point of sale as unavailable', async () => {
    const foreign = await sisp.storage.tokens.create({
      pos_id: '70001',
      owner_reference: 'customer-42',
      minimum_amount_cents: 100,
      status: TokenStatus.Active,
      enrollment_merchant_ref: 'RFOREIGN',
      enrollment_merchant_session: 'SFOREIGN',
      token: 'sisp.v2:foreign',
      token_hash: 'f'.repeat(64),
    });

    await expectRefusedWithoutWriting(
      foreign.id,
      tokenPayment(foreign.id),
      new StoredTokenUnavailableError(foreign.id),
    );
  });

  it.each([999, 0, -1, 1.5, Number.NaN])('refuses the unknown token id %s', async (tokenId) => {
    const signedBefore = signed();

    await expect(sisp.tokens.pay(tokenPayment(tokenId))).rejects.toBeInstanceOf(
      StoredTokenUnavailableError,
    );
    expect(signed()).toBe(signedBefore);
    expect(await sisp.models.transactions.list()).toEqual([]);
  });

  it.each([
    ['a transaction code outside 6, 2 and 3', { transactionCode: '1' }, 'transactionCode'],
    ['a payment without items', { items: [] }, 'items'],
    ['a service payment without its reference', { transactionCode: '2' }, 'entityCode'],
    ['a raw token in the input', { token: '123456789' }, 'token'],
  ])('refuses %s as invalid', async (_case, overrides, field) => {
    const id = await activeToken(sisp);
    const input = { ...tokenPayment(id), ...overrides } as StoredTokenPaymentInput;
    const refusal = sisp.tokens.pay(input);

    await expect(refusal).rejects.toBeInstanceOf(InvalidStoredTokenPaymentError);
    await expect(refusal).rejects.toHaveProperty(['errors', field]);
    expect(await sisp.models.transactions.list()).toEqual([]);
  });

  it('refuses to pay without a current encryption key', async () => {
    const keyless = await createTokenSisp({ appKey: undefined });

    await expect(keyless.tokens.pay(tokenPayment(1))).rejects.toBeInstanceOf(
      TokenEncryptionKeyMissingError,
    );
    await keyless.destroy();
  });

  it('refuses to pay through a scoped instance with other credentials', async () => {
    const id = await activeToken(sisp);
    const scoped = sisp.forCredentials({ posId: '70001', posAutCode: 'OTHER' });

    await expect(scoped.tokens.pay(tokenPayment(id))).rejects.toBeInstanceOf(TokenCredentialsError);
    expect(await sisp.models.transactions.list()).toEqual([]);
  });

  it('pays through a scoped instance with the default credentials', async () => {
    const id = await activeToken(sisp);
    const scoped = sisp.forCredentials({ posId: '90051', posAutCode: 'TEST_POS_AUT_CODE' });

    const { transaction } = await scoped.tokens.pay(tokenPayment(id));

    expect(transaction).toMatchObject({ token_id: id, tokenized: true });
  });
});

describe('the currency of a stored token payment', () => {
  it('refuses a currency the configuration allows but the point of sale does not pay in', async () => {
    const multiCurrency = await createTokenSisp({
      paymentValidation: { allowedCurrencies: ['132', '978'] },
    });
    const id = await activeToken(multiCurrency);
    const refusal = multiCurrency.tokens.pay(tokenPayment(id, { currency: '978' }));

    await expect(refusal).rejects.toBeInstanceOf(InvalidStoredTokenPaymentError);
    await expect(refusal).rejects.toHaveProperty(['errors', 'currency']);
    expect(await multiCurrency.models.transactions.list()).toEqual([]);
    await multiCurrency.destroy();
  });

  it('accepts the currency of the point of sale written out', async () => {
    const { transaction } = await sisp.tokens.pay(
      tokenPayment(await activeToken(sisp), { currency: '132' }),
    );

    expect(transaction.currency).toBe('132');
  });

  it('signs an empty currency as the currency of the point of sale', async () => {
    const { transaction, paymentRequest } = await sisp.tokens.pay(
      tokenPayment(await activeToken(sisp), { currency: '' }),
    );

    expect(paymentRequest.currency).toBe('132');
    expect(transaction.currency).toBe('132');
  });
});
