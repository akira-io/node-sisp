import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import type { SispStorage, SispStorageTx } from '../../core/contracts/storage';
import { TokenStatus } from '../../domain/enums/token-status';
import { TransactionCode } from '../../domain/enums/transaction-code';
import {
  InvalidTokenCancellationError,
  StoredTokenUnavailableError,
} from '../../domain/errors/exceptions';
import type { TokenRecord } from '../../domain/records';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import type { SispCredentials } from '../../domain/value-objects/sisp-credentials';
import type { ResolvedSispConfig } from '../config';
import {
  fixedWidthIdentifiers,
  signTokenRequest,
  TokenRequestIdentifiersTakenError,
  withFreshIdentifiersOnCollision,
} from '../tokens/token-request';
import type { TokenVault } from '../tokens/token-vault';

interface CancellationTarget {
  tokenId: number;
  ownerReference: string;
}

function ownerReferenceOf(target: CancellationTarget): string | null {
  const trimmed = typeof target.ownerReference === 'string' ? target.ownerReference.trim() : '';

  return trimmed === '' ? null : trimmed;
}

function isCurrentCancellationPair(
  locked: TokenRecord,
  identifiers: { merchantRef: string; merchantSession: string },
): boolean {
  return (
    locked.cancellation_merchant_ref === identifiers.merchantRef &&
    locked.cancellation_merchant_session === identifiers.merchantSession
  );
}

export class RequestTokenCancellationAction {
  constructor(
    private readonly config: ResolvedSispConfig,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly storage: SispStorage,
    private readonly tokenVault: () => TokenVault,
  ) {}

  async handle(tokenId: number, ownerReference: string): Promise<PaymentRequest> {
    const vault = this.tokenVault();

    vault.assertCurrentKey();

    const credentials = this.credentialsResolver.resolve();

    return withFreshIdentifiersOnCollision(this.config.identifierGeneration, () =>
      this.storage.transaction((tx) =>
        this.cancelLocked(tx, { tokenId, ownerReference }, credentials, vault),
      ),
    );
  }

  private async cancelLocked(
    tx: SispStorageTx,
    target: CancellationTarget,
    credentials: SispCredentials,
    vault: TokenVault,
  ): Promise<PaymentRequest> {
    const locked = await tx.tokens.lockById(target.tokenId);

    if (
      locked === null ||
      locked.token === null ||
      locked.pos_id !== credentials.posId ||
      locked.owner_reference !== ownerReferenceOf(target) ||
      !this.isCancellable(locked)
    ) {
      throw new StoredTokenUnavailableError(target.tokenId);
    }

    const identifiers = fixedWidthIdentifiers(
      this.config.generators,
      (invalidFields) => new InvalidTokenCancellationError(invalidFields),
    );

    if (
      isCurrentCancellationPair(locked, identifiers) ||
      (await tx.tokens.findByEnrollmentRequest(
        identifiers.merchantRef,
        identifiers.merchantSession,
      )) !== null
    ) {
      throw new TokenRequestIdentifiersTakenError();
    }

    const request = signTokenRequest(this.config, credentials, {
      ...identifiers,
      amount: 0,
      transactionCode: TransactionCode.TokenCancel,
      token: vault.open(locked.token),
    });

    await tx.tokenRequestPairs.claim({
      merchant_ref: request.merchantRef,
      merchant_session: request.merchantSession,
      token_id: locked.id,
    });

    await tx.tokens.update(locked.id, {
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: request.merchantRef,
      cancellation_merchant_session: request.merchantSession,
    });

    return request;
  }

  private isCancellable(locked: TokenRecord): boolean {
    if (locked.status === TokenStatus.Active) {
      return true;
    }

    if (locked.status !== TokenStatus.Cancelling) {
      return false;
    }

    const staleAfterMs = this.config.tokens.staleCancellationMinutes * 60_000;
    const requestedAt = locked.updated_at === null ? Number.NaN : Date.parse(locked.updated_at);

    return Number.isNaN(requestedAt) || Date.now() - requestedAt >= staleAfterMs;
  }
}
