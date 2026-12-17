import { describe, expect, it } from 'vitest';
import {
  assertStoredTokenUsable,
  capeVerdeDate,
  type StoredTokenUse,
} from '../../src/application/tokens/stored-token-policy';
import { StoredTokenLimit } from '../../src/domain/enums/stored-token-limit';
import { TokenStatus } from '../../src/domain/enums/token-status';
import {
  StoredTokenLimitExceededError,
  StoredTokenUnavailableError,
} from '../../src/domain/errors/exceptions';
import type { TokenRecord } from '../../src/domain/records';

function storedToken(overrides: Partial<TokenRecord> = {}): TokenRecord {
  return {
    id: 7,
    pos_id: '90051',
    owner_reference: 'customer-42',
    token: 'sisp.v2:sealed',
    token_hash: 'a'.repeat(64),
    description: 'Synthetic card',
    pan_last4: '4321',
    minimum_amount_cents: 1_000,
    max_transactions: 3,
    max_amount_cents: 50_000,
    limit_date: '2026-12-17',
    status: TokenStatus.Active,
    enrollment_merchant_ref: 'RENROLL',
    enrollment_merchant_session: 'SENROLL',
    cancellation_merchant_ref: null,
    cancellation_merchant_session: null,
    enrollment_message_id: 'MSG1',
    cancellation_message_id: null,
    activated_at: null,
    cancelled_at: null,
    created_at: null,
    updated_at: null,
    ...overrides,
  };
}

const use: StoredTokenUse = {
  tokenId: 7,
  posId: '90051',
  ownerReference: 'customer-42',
  amountCents: 10_000,
  today: '2026-12-17',
};

const noUsage = { count: 0, totalCents: 0 };

function limitOf(run: () => void): string | null {
  try {
    run();
  } catch (error) {
    if (error instanceof StoredTokenLimitExceededError) {
      return error.limit;
    }

    throw error;
  }

  return null;
}

describe('assertStoredTokenUsable', () => {
  it('accepts an active token of the owner within every limit', () => {
    expect(() => assertStoredTokenUsable(storedToken(), use, noUsage)).not.toThrow();
  });

  it.each([
    ['a missing token', null, use],
    ['a token without a stored value', storedToken({ token: null }), use],
    ['a token of another point of sale', storedToken({ pos_id: '70001' }), use],
    ['a token of another owner', storedToken({ owner_reference: 'customer-7' }), use],
    ['a blank owner reference', storedToken(), { ...use, ownerReference: '  ' }],
    ['a pending token', storedToken({ status: TokenStatus.Pending }), use],
    ['a failed token', storedToken({ status: TokenStatus.Failed }), use],
    ['a cancelling token', storedToken({ status: TokenStatus.Cancelling }), use],
    ['a cancelled token', storedToken({ status: TokenStatus.Cancelled }), use],
  ])('refuses %s as unavailable', (_case, token, tokenUse) => {
    expect(() => assertStoredTokenUsable(token, tokenUse, noUsage)).toThrow(
      new StoredTokenUnavailableError(7),
    );
  });

  it('compares the owner reference after trimming it', () => {
    expect(() =>
      assertStoredTokenUsable(storedToken(), { ...use, ownerReference: ' customer-42 ' }, noUsage),
    ).not.toThrow();
  });

  it('accepts the payment on the limit date itself and refuses it the day after', () => {
    expect(limitOf(() => assertStoredTokenUsable(storedToken(), use, noUsage))).toBeNull();
    expect(
      limitOf(() =>
        assertStoredTokenUsable(storedToken(), { ...use, today: '2026-12-18' }, noUsage),
      ),
    ).toBe(StoredTokenLimit.LimitDate);
  });

  it('accepts a token without a limit date', () => {
    expect(
      limitOf(() =>
        assertStoredTokenUsable(
          storedToken({ limit_date: null }),
          { ...use, today: '2099-01-01' },
          noUsage,
        ),
      ),
    ).toBeNull();
  });

  it('refuses a token that already paid its maximum number of payments', () => {
    expect(
      limitOf(() => assertStoredTokenUsable(storedToken(), use, { count: 2, totalCents: 0 })),
    ).toBeNull();
    expect(
      limitOf(() => assertStoredTokenUsable(storedToken(), use, { count: 3, totalCents: 0 })),
    ).toBe(StoredTokenLimit.MaxTransactions);
    expect(
      limitOf(() =>
        assertStoredTokenUsable(storedToken({ max_transactions: null }), use, {
          count: 900,
          totalCents: 0,
        }),
      ),
    ).toBeNull();
  });

  it('refuses a payment that would pass the maximum total amount', () => {
    expect(
      limitOf(() => assertStoredTokenUsable(storedToken(), use, { count: 1, totalCents: 40_000 })),
    ).toBeNull();
    expect(
      limitOf(() => assertStoredTokenUsable(storedToken(), use, { count: 1, totalCents: 40_001 })),
    ).toBe(StoredTokenLimit.MaxAmount);
    expect(
      limitOf(() =>
        assertStoredTokenUsable(storedToken({ max_amount_cents: null }), use, {
          count: 1,
          totalCents: 9_000_000,
        }),
      ),
    ).toBeNull();
  });

  it('refuses a payment below the minimum amount of the token', () => {
    expect(
      limitOf(() =>
        assertStoredTokenUsable(storedToken(), { ...use, amountCents: 1_000 }, noUsage),
      ),
    ).toBeNull();
    expect(
      limitOf(() => assertStoredTokenUsable(storedToken(), { ...use, amountCents: 999 }, noUsage)),
    ).toBe(StoredTokenLimit.MinimumAmount);
  });

  it('names the token and the limit in the error', () => {
    const error = new StoredTokenLimitExceededError(7, StoredTokenLimit.MaxAmount);

    expect(error).toMatchObject({ tokenId: 7, limit: 'max-amount' });
    expect(error.message).toBe('The payment would exceed the maximum total amount of the token.');
  });
});

describe('capeVerdeDate', () => {
  it('reads the calendar date in Cape Verde, one hour behind UTC', () => {
    expect(capeVerdeDate(new Date('2026-12-18T00:30:00Z'))).toBe('2026-12-17');
    expect(capeVerdeDate(new Date('2026-12-18T01:00:00Z'))).toBe('2026-12-18');
  });

  it('pads the month and the day and crosses the year in Cape Verde time', () => {
    expect(capeVerdeDate(new Date('2026-03-05T12:00:00Z'))).toBe('2026-03-05');
    expect(capeVerdeDate(new Date('2027-01-01T00:59:59Z'))).toBe('2026-12-31');
  });
});
