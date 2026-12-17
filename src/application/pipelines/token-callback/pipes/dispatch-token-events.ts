import type { TokenCallbackPipe } from '../../../../core/contracts/pipes';
import { TokenStatus } from '../../../../domain/enums/token-status';
import { tokenSummaryFrom } from '../../../../domain/value-objects/token-summary';
import type { SispEventEmitter } from '../../../events';
import type { TokenCallbackContext } from '../token-callback-context';

const IDENTIFIER_MAX_LENGTH = 15;

export class DispatchTokenEvents implements TokenCallbackPipe {
  constructor(private readonly events: SispEventEmitter) {}

  async handle(context: TokenCallbackContext, next: () => Promise<void>): Promise<void> {
    await next();

    if (context.failureReason !== null) {
      this.events.emit('token:callback-rejected', {
        reason: context.failureReason,
        merchantRef: context.merchantRef.slice(0, IDENTIFIER_MAX_LENGTH),
        merchantSession: context.merchantSession.slice(0, IDENTIFIER_MAX_LENGTH),
      });

      return;
    }

    if (context.outcome === null) {
      return;
    }

    const { record, reason } = context.outcome;

    this.events.emit(
      record.status === TokenStatus.Active ? 'token:enrolled' : 'token:enrollment-failed',
      { token: tokenSummaryFrom(record), reason },
    );
  }
}
