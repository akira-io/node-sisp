import type { FailPendingTokenEnrollmentAction } from '../../application/actions/fail-pending-token-enrollment';
import type { RestoreCancellingTokenAction } from '../../application/actions/restore-cancelling-token';
import type { ResolvedSispConfig } from '../../application/config';
import type { HandleTokenCallbackPipeline } from '../../application/pipelines/token-callback/handle-token-callback-pipeline';
import { TokenCallbackContext } from '../../application/pipelines/token-callback/token-callback-context';
import { type SispSideEffect, SispSideEffects } from '../../application/side-effects';
import { CallbackRejectionReasons } from '../../domain/enums/callback-rejection-reason';
import type { TokenRecord } from '../../domain/records';
import { cancellationPayloadFrom, isUserCancelled } from './callback-processing';
import type { HttpRequestInfo } from './request-info';
import { type HttpResult, redirect } from './results';

export interface TokenCallbackHandlersDeps {
  config: ResolvedSispConfig;
  pipeline: HandleTokenCallbackPipeline;
  failPendingEnrollment: FailPendingTokenEnrollmentAction;
  restoreCancellingToken: RestoreCancellingTokenAction;
}

export class TokenCallbackHandlers {
  constructor(private readonly deps: TokenCallbackHandlersDeps) {}

  async handle(request: HttpRequestInfo): Promise<HttpResult> {
    const isPost = request.method.toUpperCase() === 'POST';
    const isSignedPost = isPost && isSignedResponse(request.body);

    if (!isSignedPost && isUserCancelled(request)) {
      await this.settleUserCancellation(request);

      return redirect(this.deps.config.redirectUrl);
    }

    if (isPost) {
      await this.deps.pipeline.run(new TokenCallbackContext(request.body));
    }

    return redirect(this.deps.config.redirectUrl);
  }

  private async settleUserCancellation(request: HttpRequestInfo): Promise<void> {
    const { merchantRef, merchantSession } = cancellationPayloadFrom(request);
    const reason = CallbackRejectionReasons.UserCancelled;

    const failed = await this.quietly(SispSideEffects.FailUserCancelledTokenEnrollment, () =>
      this.deps.failPendingEnrollment.handle(merchantRef, merchantSession, reason),
    );

    if (failed !== null) {
      return;
    }

    await this.quietly(SispSideEffects.RestoreUserCancelledTokenCancellation, () =>
      this.deps.restoreCancellingToken.handle(merchantRef, merchantSession, reason),
    );
  }

  private async quietly(
    sideEffect: SispSideEffect,
    work: () => Promise<TokenRecord | null>,
  ): Promise<TokenRecord | null> {
    try {
      return await work();
    } catch (error) {
      try {
        this.deps.config.onSideEffectError?.(sideEffect, error);
      } catch {}

      return null;
    }
  }
}

function isSignedResponse(body: Record<string, unknown>): boolean {
  return isPresent(body.messageType) && isPresent(body.resultFingerPrint);
}

function isPresent(value: unknown): boolean {
  return typeof value === 'string' ? value.trim() !== '' : typeof value === 'number';
}
