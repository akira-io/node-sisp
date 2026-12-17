import { fromCents } from '../../support/sisp-amount';
import type { TokenStatus } from '../enums/token-status';
import type { TokenRecord } from '../records';

export const TOKEN_OWNER_REFERENCE_MAX_LENGTH = 255;

export interface TokenSummary {
  readonly id: number;
  readonly ownerReference: string;
  readonly status: TokenStatus;
  readonly description: string | null;
  readonly panLast4: string | null;
  readonly minimumAmount: number;
  readonly maxTransactions: number | null;
  readonly maxAmount: number | null;
  readonly limitDate: string | null;
  readonly usedTransactions: number;
  readonly usedAmount: number;
}

export function tokenSummaryFrom(record: TokenRecord): TokenSummary {
  return Object.freeze({
    id: record.id,
    ownerReference: record.owner_reference,
    status: record.status,
    description: record.description,
    panLast4: record.pan_last4,
    minimumAmount: fromCents(record.minimum_amount_cents),
    maxTransactions: record.max_transactions,
    maxAmount: record.max_amount_cents === null ? null : fromCents(record.max_amount_cents),
    limitDate: record.limit_date,
    usedTransactions: 0,
    usedAmount: 0,
  });
}
