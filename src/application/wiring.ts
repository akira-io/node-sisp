import type { CredentialsResolver } from '../core/contracts/credentials-resolver';
import type { CallbackPipe, PaymentPipe } from '../core/contracts/pipes';
import type { SispStorage } from '../core/contracts/storage';
import { createSispManager, type SispManager } from '../infrastructure/drivers/sisp-manager';
import { BuildRequestPayloadAction } from './actions/build-request-payload';
import { FailPendingTokenEnrollmentAction } from './actions/fail-pending-token-enrollment';
import { FailTransactionAction } from './actions/fail-transaction';
import { PayWithStoredTokenAction } from './actions/pay-with-stored-token';
import { ReconcileTransactionStatusAction } from './actions/reconcile-transaction-status';
import { RequestTokenCancellationAction } from './actions/request-token-cancellation';
import { RequestTokenEnrollmentAction } from './actions/request-token-enrollment';
import { RestoreCancellingTokenAction } from './actions/restore-cancelling-token';
import { StoreRequestMetadataAction } from './actions/store-request-metadata';
import { UpdateInvoiceStatusAction } from './actions/update-invoice-status';
import type { ResolvedSispConfig } from './config';
import type { SispEventEmitter } from './events';
import { HandleCallbackPipeline } from './pipelines/callback/handle-callback-pipeline';
import { ApplyTransactionStatus } from './pipelines/callback/pipes/apply-transaction-status';
import { DispatchPaymentEvents } from './pipelines/callback/pipes/dispatch-payment-events';
import { EnsureCallbackMatchesTransaction } from './pipelines/callback/pipes/ensure-callback-matches-transaction';
import { ResolveTransaction } from './pipelines/callback/pipes/resolve-transaction';
import { SettleTotalReversal } from './pipelines/callback/pipes/settle-total-reversal';
import { ValidateFingerprint } from './pipelines/callback/pipes/validate-fingerprint';
import { BuildPaymentRequest } from './pipelines/payment/pipes/build-payment-request';
import { CaptureRequestMetadata } from './pipelines/payment/pipes/capture-request-metadata';
import { EnforceRateLimits } from './pipelines/payment/pipes/enforce-rate-limits';
import { EnsureIpIsNotBlacklisted } from './pipelines/payment/pipes/ensure-ip-is-not-blacklisted';
import { PersistTransaction } from './pipelines/payment/pipes/persist-transaction';
import { ProcessPaymentPipeline } from './pipelines/payment/process-payment-pipeline';
import { HandleTokenCallbackPipeline } from './pipelines/token-callback/handle-token-callback-pipeline';
import { ApplyTokenOutcome } from './pipelines/token-callback/pipes/apply-token-outcome';
import { DispatchTokenEvents } from './pipelines/token-callback/pipes/dispatch-token-events';
import { EnsureTokenCallbackWithinProtocol } from './pipelines/token-callback/pipes/ensure-token-callback-within-protocol';
import { ParseTokenCallback } from './pipelines/token-callback/pipes/parse-token-callback';
import { ResolveTokenRequest } from './pipelines/token-callback/pipes/resolve-token-request';
import { ValidateTokenFingerprint } from './pipelines/token-callback/pipes/validate-token-fingerprint';
import { BuildSandboxPayloadAction } from './sandbox';
import type { SispModels } from './sisp';
import { SispTokens } from './tokens/sisp-tokens';
import { TokenVault } from './tokens/token-vault';

export interface CredentialScopedServices {
  manager: SispManager;
  buildRequestPayload: BuildRequestPayloadAction;
  buildSandboxPayload: BuildSandboxPayloadAction;
  callbackPipeline: HandleCallbackPipeline;
  paymentPipeline: () => ProcessPaymentPipeline;
  updateInvoiceStatus: UpdateInvoiceStatusAction;
  reconcileTransaction: ReconcileTransactionStatusAction;
  tokens: SispTokens;
  tokenCallbackPipeline: HandleTokenCallbackPipeline;
  failPendingTokenEnrollment: FailPendingTokenEnrollmentAction;
  restoreCancellingToken: RestoreCancellingTokenAction;
}

export function wireCredentialScopedServices(
  storage: SispStorage,
  config: ResolvedSispConfig,
  events: SispEventEmitter,
  models: SispModels,
  credentialsResolver: CredentialsResolver,
  assertDefaultTokenCredentials: () => void = () => {},
): CredentialScopedServices {
  const manager = createSispManager(config, credentialsResolver);
  const buildRequestPayload = new BuildRequestPayloadAction(config, credentialsResolver);
  const buildSandboxPayload = new BuildSandboxPayloadAction(config, credentialsResolver);
  const failTransaction = new FailTransactionAction(storage);
  const updateInvoiceStatus = new UpdateInvoiceStatusAction(models.invoices);

  const callbackPipeline = new HandleCallbackPipeline(
    customizePipes(config.pipelines.callback, [
      new ResolveTransaction(storage),
      new ValidateFingerprint(credentialsResolver),
      new SettleTotalReversal(storage, credentialsResolver, events),
      new EnsureCallbackMatchesTransaction(config, credentialsResolver, failTransaction, events),
      new ApplyTransactionStatus(storage),
      new DispatchPaymentEvents(events),
    ]),
  );

  const reconcileTransaction = new ReconcileTransactionStatusAction(manager, storage, events);
  let paymentPipeline: ProcessPaymentPipeline | null = null;
  const resolvePaymentPipeline = () => {
    paymentPipeline ??= createPaymentPipeline(
      storage,
      config,
      credentialsResolver,
      buildRequestPayload,
    );

    return paymentPipeline;
  };
  const tokenVault = () => new TokenVault(storage.tokenCrypto());
  const tokens = new SispTokens(
    new RequestTokenEnrollmentAction(config, credentialsResolver, storage.tokens, tokenVault),
    new RequestTokenCancellationAction(config, credentialsResolver, storage, tokenVault),
    new PayWithStoredTokenAction(
      config,
      credentialsResolver,
      storage,
      tokenVault,
      resolvePaymentPipeline,
    ),
    storage.tokens,
    credentialsResolver,
    assertDefaultTokenCredentials,
  );
  const tokenCallbackPipeline = new HandleTokenCallbackPipeline([
    new DispatchTokenEvents(events),
    new ParseTokenCallback(),
    new ValidateTokenFingerprint(credentialsResolver),
    new EnsureTokenCallbackWithinProtocol(),
    new ResolveTokenRequest(storage.tokens),
    new ApplyTokenOutcome(storage, tokenVault),
  ]);

  return {
    manager,
    buildRequestPayload,
    buildSandboxPayload,
    callbackPipeline,
    paymentPipeline: resolvePaymentPipeline,
    updateInvoiceStatus,
    reconcileTransaction,
    tokens,
    tokenCallbackPipeline,
    failPendingTokenEnrollment: new FailPendingTokenEnrollmentAction(
      storage,
      credentialsResolver,
      events,
    ),
    restoreCancellingToken: new RestoreCancellingTokenAction(storage, credentialsResolver, events),
  };
}

function createPaymentPipeline(
  storage: SispStorage,
  config: ResolvedSispConfig,
  credentialsResolver: CredentialsResolver,
  buildRequestPayload: BuildRequestPayloadAction,
): ProcessPaymentPipeline {
  const preflightPipes = [
    new EnsureIpIsNotBlacklisted(storage.blacklist),
    new EnforceRateLimits(
      storage.rateLimits,
      config.rateLimiting,
      credentialsResolver,
      config.appKey,
    ),
  ];

  return new ProcessPaymentPipeline(
    customizePipes(config.pipelines.payment, [
      ...preflightPipes,
      new BuildPaymentRequest(buildRequestPayload),
      new PersistTransaction(config, storage, buildRequestPayload),
      ...(config.security.collectMetadata
        ? [new CaptureRequestMetadata(new StoreRequestMetadataAction(storage.requestMetadata))]
        : []),
    ]),
    preflightPipes,
  );
}

export function customizePipes<TPipe extends PaymentPipe | CallbackPipe>(
  customize: ((defaults: TPipe[]) => TPipe[]) | undefined,
  defaults: TPipe[],
): TPipe[] {
  return customize ? customize(defaults) : defaults;
}
