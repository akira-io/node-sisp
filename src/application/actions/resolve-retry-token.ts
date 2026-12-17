import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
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
  type StoredTokenUse,
  type UsableStoredToken,
} from '../tokens/stored-token-policy';
import type { TokenVault } from '../tokens/token-vault';

type RetriedTransaction = Pick<
  TransactionRecord,
  'token_id' | 'tokenized' | 'amount_cents' | 'payload'
>;

const NO_STORED_TOKEN = 0;

export class ResolveRetryTokenAction {
  constructor(
    private readonly storage: SispStorage,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly tokenVault: () => TokenVault,
  ) {}

  async handle(transaction: RetriedTransaction): Promise<string> {
    const tokenId = transaction.token_id ?? null;

    if (tokenId === null) {
      return payloadToken(transaction);
    }

    const vault = this.tokenVault();

    vault.assertCurrentKey();

    const posId = this.credentialsResolver.resolve().posId;
    const token = await this.storage.transaction(async (tx) =>
      usableToken(
        await tx.tokens.lockById(tokenId),
        { tokenId, posId, amountCents: transaction.amount_cents },
        await tx.transactions.tokenUsage(tokenId),
      ),
    );

    return vault.open(token.token);
  }

  async isUsable(transaction: RetriedTransaction): Promise<boolean> {
    const tokenId = transaction.token_id ?? null;

    if (tokenId === null) {
      return !isOrphanTokenPayment(transaction);
    }

    try {
      usableToken(
        await this.storage.tokens.findById(tokenId),
        {
          tokenId,
          posId: this.credentialsResolver.resolve().posId,
          amountCents: transaction.amount_cents,
        },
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

function payloadToken(transaction: RetriedTransaction): string {
  if (isOrphanTokenPayment(transaction)) {
    throw new StoredTokenUnavailableError(NO_STORED_TOKEN);
  }

  return storedRequestToken(transaction.payload);
}

function isOrphanTokenPayment(transaction: RetriedTransaction): boolean {
  return transaction.tokenized && storedRequestToken(transaction.payload) === '';
}

function usableToken(
  token: TokenRecord | null,
  retry: Pick<StoredTokenUse, 'tokenId' | 'posId' | 'amountCents'>,
  usage: TokenUsage,
): UsableStoredToken {
  assertStoredTokenUsable(
    token,
    { ...retry, ownerReference: token?.owner_reference ?? null, today: capeVerdeDate() },
    usage,
  );

  return token;
}
