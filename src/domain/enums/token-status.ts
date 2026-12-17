export const TokenStatus = {
  Pending: 'pending',
  Active: 'active',
  Failed: 'failed',
  Cancelling: 'cancelling',
  Cancelled: 'cancelled',
} as const;

export type TokenStatus = (typeof TokenStatus)[keyof typeof TokenStatus];
