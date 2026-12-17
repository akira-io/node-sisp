import type { CredentialsResolver } from '../../../../core/contracts/credentials-resolver';
import type { TokenCallbackPipe } from '../../../../core/contracts/pipes';
import { CallbackRejectionReasons } from '../../../../domain/enums/callback-rejection-reason';
import { validateCallbackFingerprint } from '../../../../infrastructure/fingerprints/callback-fingerprint';
import { computeToken } from '../../../../infrastructure/fingerprints/token';
import { validateTokenCancellationFingerprint } from '../../../../infrastructure/fingerprints/token-cancellation-fingerprint';
import { validateTokenEnrollmentFingerprint } from '../../../../infrastructure/fingerprints/token-enrollment-fingerprint';
import type { TokenCallback, TokenCallbackContext } from '../token-callback-context';

export class ValidateTokenFingerprint implements TokenCallbackPipe {
  constructor(private readonly credentialsResolver: CredentialsResolver) {}

  async handle(context: TokenCallbackContext, next: () => Promise<void>): Promise<void> {
    const credentials = this.credentialsResolver.resolve();

    if (!isAuthentic(computeToken(credentials.posAutCode), context.requireCallback())) {
      context.fail(CallbackRejectionReasons.InvalidFingerprint);

      return;
    }

    context.verifiedPosId = credentials.posId;

    await next();
  }
}

function isAuthentic(secret: string, callback: TokenCallback): boolean {
  switch (callback.kind) {
    case 'enrollment':
      return validateTokenEnrollmentFingerprint(secret, callback.response);
    case 'cancellation':
      return validateTokenCancellationFingerprint(secret, callback.payload);
    case 'error':
      return validateCallbackFingerprint(secret, callback.payload);
  }
}
