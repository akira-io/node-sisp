import type { CredentialsResolver } from '../../../../core/contracts/credentials-resolver';
import type { CallbackPipe } from '../../../../core/contracts/pipes';
import { CallbackRejectionReasons } from '../../../../domain/enums/callback-rejection-reason';
import {
  isReversalCallback,
  isTotalReversalCallback,
} from '../../../../domain/value-objects/is-reversal-callback';
import { isTokenLifecycleCallback } from '../../../../domain/value-objects/is-token-lifecycle-callback';
import { verifiedCallbackPayload } from '../../../../infrastructure/fingerprints/callback-fingerprint';
import { computeToken } from '../../../../infrastructure/fingerprints/token';
import type { CallbackContext } from '../callback-context';

export class ValidateFingerprint implements CallbackPipe {
  constructor(private readonly credentialsResolver: CredentialsResolver) {}

  async handle(context: CallbackContext, next: () => Promise<void>): Promise<void> {
    const token = computeToken(this.credentialsResolver.resolve().posAutCode);

    const verified = verifiedCallbackPayload(token, context.payload);

    if (verified !== null) {
      context.payload = verified;

      if (isReversalCallback(context.payload) && !isTotalReversalCallback(context.payload)) {
        context.transactionStatusPropagated = false;
        context.fail(CallbackRejectionReasons.UnsupportedReversal);

        return;
      }

      if (isTokenLifecycleCallback(context.payload)) {
        context.transactionStatusPropagated = false;
        context.fail(CallbackRejectionReasons.UnsupportedTokenLifecycle);

        return;
      }

      await next();

      return;
    }

    context.transactionStatusPropagated = false;
    context.fail(CallbackRejectionReasons.InvalidFingerprint);
  }
}
