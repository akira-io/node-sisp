import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import type { SispStorage, TokenRepository } from '../../core/contracts/storage';
import { TokenStatus } from '../../domain/enums/token-status';
import { TransactionCode } from '../../domain/enums/transaction-code';
import { StoredTokenUnavailableError } from '../../domain/errors/exceptions';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import type { SispCredentials } from '../../domain/value-objects/sisp-credentials';
import type { ResolvedSispConfig } from '../config';
import {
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
        this.cancelLocked(tx.tokens, { tokenId, ownerReference }, credentials, vault),
      ),
    );
  }

  private async cancelLocked(
    tokens: TokenRepository,
    target: CancellationTarget,
    credentials: SispCredentials,
    vault: TokenVault,
  ): Promise<PaymentRequest> {
    const locked = await tokens.lockById(target.tokenId);

    if (
      locked === null ||
      locked.token === null ||
      locked.pos_id !== credentials.posId ||
      locked.owner_reference !== ownerReferenceOf(target) ||
      locked.status !== TokenStatus.Active
    ) {
      throw new StoredTokenUnavailableError(target.tokenId);
    }

    const request = signTokenRequest(this.config, credentials, {
      amount: 0,
      transactionCode: TransactionCode.TokenCancel,
      token: vault.open(locked.token),
    });

    if (
      (await tokens.findByEnrollmentRequest(request.merchantRef, request.merchantSession)) !== null
    ) {
      throw new TokenRequestIdentifiersTakenError();
    }

    await tokens.update(locked.id, {
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: request.merchantRef,
      cancellation_merchant_session: request.merchantSession,
    });

    return request;
  }
}
