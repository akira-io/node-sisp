import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import type { SispStorage } from '../../core/contracts/storage';
import { TokenStatus } from '../../domain/enums/token-status';
import type { TokenRecord } from '../../domain/records';
import { tokenSummaryFrom } from '../../domain/value-objects/token-summary';
import type { SispEventEmitter } from '../events';

export class RestoreCancellingTokenAction {
  constructor(
    private readonly storage: SispStorage,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly events: SispEventEmitter,
  ) {}

  async handle(
    merchantRef: string,
    merchantSession: string,
    reason: string,
  ): Promise<TokenRecord | null> {
    if (merchantRef.trim() === '' || merchantSession.trim() === '') {
      return null;
    }

    const ref = merchantRef.trim();
    const session = merchantSession.trim();
    const record = await this.storage.tokens.findByCancellationRequest(ref, session);

    if (record === null) {
      return null;
    }

    const restored = await this.storage.transaction(async (tx) => {
      const locked = await tx.tokens.lockById(record.id);

      if (
        locked === null ||
        locked.status !== TokenStatus.Cancelling ||
        locked.cancellation_merchant_ref !== ref ||
        locked.cancellation_merchant_session !== session ||
        locked.pos_id !== this.credentialsResolver.resolve().posId
      ) {
        return null;
      }

      return tx.tokens.update(locked.id, { status: TokenStatus.Active });
    });

    if (restored !== null) {
      this.events.emit('token:cancellation-failed', { token: tokenSummaryFrom(restored), reason });
    }

    return restored;
  }
}
