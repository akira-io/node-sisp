import type { FailPendingTokenEnrollmentAction } from '../../application/actions/fail-pending-token-enrollment';
import type { ResolvedSispConfig } from '../../application/config';
import type { HandleTokenCallbackPipeline } from '../../application/pipelines/token-callback/handle-token-callback-pipeline';
import { TokenCallbackContext } from '../../application/pipelines/token-callback/token-callback-context';
import { SispSideEffects } from '../../application/side-effects';
import { CallbackRejectionReasons } from '../../domain/enums/callback-rejection-reason';
import { cancellationPayloadFrom, isUserCancelled } from './callback-processing';
import type { HttpRequestInfo } from './request-info';
import { type HttpResult, redirect } from './results';

export interface TokenCallbackHandlersDeps {
  config: ResolvedSispConfig;
  pipeline: HandleTokenCallbackPipeline;
  failPendingEnrollment: FailPendingTokenEnrollmentAction;
}

export class TokenCallbackHandlers {
  constructor(private readonly deps: TokenCallbackHandlersDeps) {}

  async handle(request: HttpRequestInfo): Promise<HttpResult> {
    if (isUserCancelled(request)) {
      const { merchantRef, merchantSession } = cancellationPayloadFrom(request);

      await this.failPendingEnrollmentQuietly(merchantRef, merchantSession);

      return redirect(this.deps.config.redirectUrl);
    }

    if (request.method.toUpperCase() === 'POST') {
      await this.deps.pipeline.run(new TokenCallbackContext(request.body));
    }

    return redirect(this.deps.config.redirectUrl);
  }

  private async failPendingEnrollmentQuietly(
    merchantRef: string,
    merchantSession: string,
  ): Promise<void> {
    try {
      await this.deps.failPendingEnrollment.handle(
        merchantRef,
        merchantSession,
        CallbackRejectionReasons.UserCancelled,
      );
    } catch (error) {
      try {
        this.deps.config.onSideEffectError?.(
          SispSideEffects.FailUserCancelledTokenEnrollment,
          error,
        );
      } catch {}
    }
  }
}
