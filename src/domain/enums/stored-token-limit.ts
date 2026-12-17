export const StoredTokenLimit = {
  LimitDate: 'limit-date',
  MaxTransactions: 'max-transactions',
  MaxAmount: 'max-amount',
  MinimumAmount: 'minimum-amount',
} as const;

export type StoredTokenLimit = (typeof StoredTokenLimit)[keyof typeof StoredTokenLimit];

export const STORED_TOKEN_LIMIT_MESSAGES: Readonly<Record<StoredTokenLimit, string>> = {
  [StoredTokenLimit.LimitDate]: 'The token has passed its limit date.',
  [StoredTokenLimit.MaxTransactions]: 'The token has reached its maximum number of payments.',
  [StoredTokenLimit.MaxAmount]: 'The payment would exceed the maximum total amount of the token.',
  [StoredTokenLimit.MinimumAmount]: 'The payment is below the minimum amount of the token.',
};
