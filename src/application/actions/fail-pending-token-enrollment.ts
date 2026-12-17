import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import type { SispStorage } from '../../core/contracts/storage';
import { TokenStatus } from '../../domain/enums/token-status';
import type { TokenRecord } from '../../domain/records';
import type { TokenChanges } from '../../domain/storage-types';
import { tokenSummaryFrom } from '../../domain/value-objects/token-summary';
import type { SispEventEmitter } from '../events';

export function failedTokenChanges(enrollmentMessageId: string | null): TokenChanges {
  return {
    status: TokenStatus.Failed,
    token: null,
    token_hash: null,
    ...(enrollmentMessageId === null ? {} : { enrollment_message_id: enrollmentMessageId }),
  };
}

export class FailPendingTokenEnrollmentAction {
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

    const record = await this.storage.tokens.findByEnrollmentRequest(
      merchantRef.trim(),
      merchantSession.trim(),
    );

    if (record === null) {
      return null;
    }

    const failed = await this.storage.transaction(async (tx) => {
      const locked = await tx.tokens.lockById(record.id);

      if (
        locked === null ||
        locked.status !== TokenStatus.Pending ||
        locked.pos_id !== this.credentialsResolver.resolve().posId
      ) {
        return null;
      }

      return tx.tokens.update(locked.id, failedTokenChanges(null));
    });

    if (failed !== null) {
      this.events.emit('token:enrollment-failed', { token: tokenSummaryFrom(failed), reason });
    }

    return failed;
  }
}
