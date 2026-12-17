import type { TokenCallbackPipe } from '../../../../core/contracts/pipes';
import type { TokenRepository } from '../../../../core/contracts/storage';
import {
  type CallbackRejectionReason,
  CallbackRejectionReasons,
} from '../../../../domain/enums/callback-rejection-reason';
import type { TokenRecord } from '../../../../domain/records';
import type {
  TokenCallback,
  TokenCallbackContext,
  TokenRequestKind,
} from '../token-callback-context';

type Resolution =
  | { readonly record: TokenRecord; readonly request: TokenRequestKind }
  | { readonly reason: CallbackRejectionReason };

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

    context.record = resolution.record;
    context.request = resolution.request;

    await next();
  }

  private async resolve(
    callback: TokenCallback,
    merchantRef: string,
    merchantSession: string,
  ): Promise<Resolution> {
    const enrollment =
      callback.kind === 'cancellation'
        ? null
        : await this.tokens.findByEnrollmentRequest(merchantRef, merchantSession);

    if (enrollment !== null) {
      return { record: enrollment, request: 'enrollment' };
    }

    const cancellation =
      callback.kind === 'enrollment'
        ? null
        : await this.tokens.findByCancellationRequest(merchantRef, merchantSession);

    if (cancellation !== null) {
      return { record: cancellation, request: 'cancellation' };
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
