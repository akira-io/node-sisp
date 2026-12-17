import type { SispStorage } from '../../core/contracts/storage';
import {
  StoredTokenLimitExceededError,
  StoredTokenUnavailableError,
} from '../../domain/errors/exceptions';
import type { TokenRecord, TransactionRecord } from '../../domain/records';
import type { TokenUsage } from '../../domain/storage-types';
import { storedRequestToken } from '../../domain/value-objects/stored-request-token';
import {
  assertStoredTokenUsable,
  capeVerdeDate,
  type UsableStoredToken,
} from '../tokens/stored-token-policy';
import type { TokenVault } from '../tokens/token-vault';

type RetriedTransaction = Pick<TransactionRecord, 'token_id' | 'amount_cents' | 'payload'>;

export class ResolveRetryTokenAction {
  constructor(
    private readonly storage: SispStorage,
    private readonly tokenVault: () => TokenVault,
  ) {}

  async handle(transaction: RetriedTransaction): Promise<string> {
    const tokenId = transaction.token_id;

    if (tokenId === null) {
      return storedRequestToken(transaction.payload);
    }

    const vault = this.tokenVault();

    vault.assertCurrentKey();

    const token = await this.storage.transaction(async (tx) =>
      usableToken(
        await tx.tokens.lockById(tokenId),
        tokenId,
        transaction.amount_cents,
        await tx.transactions.tokenUsage(tokenId),
      ),
    );

    return vault.open(token.token);
  }

  async isUsable(transaction: RetriedTransaction): Promise<boolean> {
    const tokenId = transaction.token_id;

    if (tokenId === null) {
      return true;
    }

    try {
      usableToken(
        await this.storage.tokens.findById(tokenId),
        tokenId,
        transaction.amount_cents,
        await this.storage.transactions.tokenUsage(tokenId),
      );
    } catch (error) {
      if (
        error instanceof StoredTokenUnavailableError ||
        error instanceof StoredTokenLimitExceededError
      ) {
        return false;
      }

      throw error;
    }

    return true;
  }
}

function usableToken(
  token: TokenRecord | null,
  tokenId: number,
  amountCents: number,
  usage: TokenUsage,
): UsableStoredToken {
  const use = {
    tokenId,
    posId: token?.pos_id ?? '',
    ownerReference: token?.owner_reference ?? null,
    amountCents,
    today: capeVerdeDate(),
  };

  assertStoredTokenUsable(token, use, usage);

  return token;
}
