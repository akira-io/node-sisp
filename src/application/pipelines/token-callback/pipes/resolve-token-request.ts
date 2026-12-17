import type { TokenCallbackPipe } from '../../../../core/contracts/pipes';
import type { TokenRepository } from '../../../../core/contracts/storage';
import {
  type CallbackRejectionReason,
  CallbackRejectionReasons,
} from '../../../../domain/enums/callback-rejection-reason';
import type {
  TokenCallback,
  TokenCallbackContext,
  TokenResolution,
} from '../token-callback-context';

type Resolution = TokenResolution | { readonly reason: CallbackRejectionReason };

export class ResolveTokenRequest implements TokenCallbackPipe {
  constructor(private readonly tokens: TokenRepository) {}

  async handle(context: TokenCallbackContext, next: () => Promise<void>): Promise<void> {
    const resolution = await this.resolve(
      context.requireCallback(),
      context.merchantRef,
      context.merchantSession,
    );

    if ('reason' in resolution) {
      context.fail(resolution.reason);

      return;
    }

    context.resolution = resolution;

    await next();
  }

  private async resolve(
    callback: TokenCallback,
    merchantRef: string,
    merchantSession: string,
  ): Promise<Resolution> {
    if (callback.kind !== 'cancellation') {
      const record = await this.tokens.findByEnrollmentRequest(merchantRef, merchantSession);

      if (record !== null) {
        return { request: 'enrollment', record, callback };
      }
    }

    if (callback.kind !== 'enrollment') {
      const record = await this.tokens.findByCancellationRequest(merchantRef, merchantSession);

      if (record !== null) {
        return { request: 'cancellation', record, callback };
      }
    }

    if (
      callback.kind === 'cancellation' &&
      (await this.tokens.findByEnrollmentRequest(merchantRef, merchantSession)) !== null
    ) {
      return { reason: CallbackRejectionReasons.DetailsMismatch };
    }

    return { reason: CallbackRejectionReasons.UnknownTokenRequest };
  }
}
