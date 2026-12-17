import { StoredTokenLimit } from '../../domain/enums/stored-token-limit';
import { TokenStatus } from '../../domain/enums/token-status';
import {
  StoredTokenLimitExceededError,
  StoredTokenUnavailableError,
} from '../../domain/errors/exceptions';
import type { TokenRecord } from '../../domain/records';
import type { TokenUsage } from '../../domain/storage-types';

const CAPE_VERDE_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Atlantic/Cape_Verde',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export interface StoredTokenUse {
  tokenId: number;
  posId: string;
  ownerReference: string | null;
  amountCents: number;
  today: string;
}

export type UsableStoredToken = TokenRecord & { token: string };

export function capeVerdeDate(now: Date = new Date()): string {
  const parts = CAPE_VERDE_DATE.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';

  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function assertStoredTokenUsable(
  token: TokenRecord | null,
  use: StoredTokenUse,
  usage: TokenUsage,
): asserts token is UsableStoredToken {
  if (!isAvailable(token, use)) {
    throw new StoredTokenUnavailableError(use.tokenId);
  }

  const exceeded = exceededLimit(token, use, usage);

  if (exceeded !== null) {
    throw new StoredTokenLimitExceededError(use.tokenId, exceeded);
  }
}

function isAvailable(token: TokenRecord | null, use: StoredTokenUse): token is UsableStoredToken {
  const ownerReference = use.ownerReference?.trim() ?? '';

  return (
    token !== null &&
    token.token !== null &&
    token.pos_id === use.posId &&
    ownerReference !== '' &&
    token.owner_reference === ownerReference &&
    token.status === TokenStatus.Active
  );
}

function exceededLimit(
  token: TokenRecord,
  use: StoredTokenUse,
  usage: TokenUsage,
): StoredTokenLimit | null {
  const checks: ReadonlyArray<readonly [StoredTokenLimit, boolean]> = [
    [StoredTokenLimit.LimitDate, token.limit_date !== null && use.today > token.limit_date],
    [
      StoredTokenLimit.MaxTransactions,
      token.max_transactions !== null && usage.count >= token.max_transactions,
    ],
    [
      StoredTokenLimit.MaxAmount,
      token.max_amount_cents !== null &&
        usage.totalCents + use.amountCents > token.max_amount_cents,
    ],
    [StoredTokenLimit.MinimumAmount, use.amountCents < token.minimum_amount_cents],
  ];

  return checks.find(([, exceeded]) => exceeded)?.[0] ?? null;
}
