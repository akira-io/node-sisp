import type { TokenCallbackPipe } from '../../../../core/contracts/pipes';
import type { TokenRepository } from '../../../../core/contracts/storage';
import { CallbackRejectionReasons } from '../../../../domain/enums/callback-rejection-reason';
import type { TokenCallbackContext } from '../token-callback-context';

export class ResolveTokenRequest implements TokenCallbackPipe {
  constructor(private readonly tokens: TokenRepository) {}

  async handle(context: TokenCallbackContext, next: () => Promise<void>): Promise<void> {
    const record = await this.tokens.findByEnrollmentRequest(
      context.merchantRef,
      context.merchantSession,
    );

    if (record === null) {
      context.fail(CallbackRejectionReasons.UnknownTokenRequest);

      return;
    }

    context.record = record;

    await next();
  }
}
