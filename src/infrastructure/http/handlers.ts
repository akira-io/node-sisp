import type { CanRetryPaymentAction } from '../../application/actions/can-retry-payment';
import type { CancelTransactionAction } from '../../application/actions/cancel-transaction';
import type { CreateRetryPaymentAttemptAction } from '../../application/actions/create-retry-payment-attempt';
import type { FailPendingTokenEnrollmentAction } from '../../application/actions/fail-pending-token-enrollment';
import type { RefundTransactionAction } from '../../application/actions/refund-transaction';
import type { RestoreCancellingTokenAction } from '../../application/actions/restore-cancelling-token';
import type { RetryPaymentAction } from '../../application/actions/retry-payment';
import type { StoreRequestMetadataAction } from '../../application/actions/store-request-metadata';
import type { UpdateInvoiceStatusAction } from '../../application/actions/update-invoice-status';
import type { ResolvedSispConfig } from '../../application/config';
import type { SispEventEmitter } from '../../application/events';
import type { ProcessPaymentPipeline } from '../../application/pipelines/payment/process-payment-pipeline';
import type { HandleTokenCallbackPipeline } from '../../application/pipelines/token-callback/handle-token-callback-pipeline';
import type { BuildSandboxPayloadAction } from '../../application/sandbox';
import type {
  CallbackVerifier,
  StoredCallbackOutcome,
} from '../../core/contracts/callback-verifier';
import type {
  InvoiceRepository,
  PaymentIntentRepository,
  RateLimitRepository,
  TransactionAttemptRepository,
  TransactionRepository,
} from '../../core/contracts/storage';
import type { TransactionAttemptRecord } from '../../domain/records';
import {
  type PaymentRequest,
  paymentRequestToFormFields,
} from '../../domain/value-objects/payment-request';
import type { UrlSigner } from '../../support/signed-url';
import { fromCents } from '../../support/sisp-amount';
import type { SispManager } from '../drivers/sisp-manager';
import { renderAutoSubmitForm } from './auto-submit-form';
import { CallbackHandlers } from './callback-handlers';
import { buildGatewayFormAction } from './gateway-form-action';
import { guardErrorResult } from './guard-error-result';
import { LifecycleHandlers } from './lifecycle-handlers';
import { PaymentContextResolver } from './payment-context-resolver';
import { callbackErrorFrom } from './payment-response';
import type { HttpRequestInfo } from './request-info';
import { type HttpResult, html, invalidData, json, redirect } from './results';
import { SandboxHandlers } from './sandbox-handlers';
import type { StatelessHttpHandlers } from './stateless-handlers';
import { TokenCallbackHandlers } from './token-callback-handlers';
import { type PaymentValidationResult, validatePaymentInput } from './validate-payment-input';

export interface SispHandlersDeps {
  config: ResolvedSispConfig;
  manager: SispManager;
  paymentPipeline: ProcessPaymentPipeline;
  callbackVerifier: CallbackVerifier<StoredCallbackOutcome>;
  transactions: TransactionRepository;
  attempts: TransactionAttemptRepository;
  paymentIntents: PaymentIntentRepository;
  invoices: InvoiceRepository;
  storeMetadata: StoreRequestMetadataAction;
  updateInvoiceStatus: UpdateInvoiceStatusAction;
  buildSandboxPayload: BuildSandboxPayloadAction;
  cancelTransaction: CancelTransactionAction;
  retryPayment: RetryPaymentAction;
  createRetryAttempt: CreateRetryPaymentAttemptAction;
  canRetryPayment: CanRetryPaymentAction;
  refundTransaction: RefundTransactionAction;
  rateLimits: RateLimitRepository;
  urlSigner: UrlSigner;
  events: SispEventEmitter;
  tokenCallbackPipeline: HandleTokenCallbackPipeline;
  failPendingTokenEnrollment: FailPendingTokenEnrollmentAction;
  restoreCancellingToken: RestoreCancellingTokenAction;
}

export class SispHttpHandlers implements StatelessHttpHandlers {
  private readonly config: ResolvedSispConfig;
  private readonly manager: SispManager;
  private readonly transactions: TransactionRepository;
  private readonly attempts: TransactionAttemptRepository;
  private readonly lifecycle: LifecycleHandlers;
  private readonly paymentContexts: PaymentContextResolver;
  private readonly callbackHandlers: CallbackHandlers;
  private readonly sandboxHandlers: SandboxHandlers;
  private readonly tokenCallbackHandlers: TokenCallbackHandlers;

  constructor(deps: SispHandlersDeps) {
    this.config = deps.config;
    this.manager = deps.manager;
    this.transactions = deps.transactions;
    this.attempts = deps.attempts;
    this.sandboxHandlers = new SandboxHandlers({
      config: deps.config,
      buildSandboxPayload: deps.buildSandboxPayload,
    });
    this.paymentContexts = new PaymentContextResolver({
      config: deps.config,
      paymentPipeline: deps.paymentPipeline,
      transactions: deps.transactions,
      attempts: deps.attempts,
      paymentIntents: deps.paymentIntents,
      createRetryAttempt: deps.createRetryAttempt,
      canRetryPayment: deps.canRetryPayment,
    });
    this.lifecycle = new LifecycleHandlers({
      config: deps.config,
      manager: deps.manager,
      transactions: deps.transactions,
      attempts: deps.attempts,
      cancelTransaction: deps.cancelTransaction,
      retryPayment: deps.retryPayment,
      createRetryAttempt: deps.createRetryAttempt,
      canRetryPayment: deps.canRetryPayment,
      refundTransaction: deps.refundTransaction,
      rateLimits: deps.rateLimits,
      urlSigner: deps.urlSigner,
    });
    this.callbackHandlers = new CallbackHandlers({
      config: deps.config,
      transactions: deps.transactions,
      attempts: deps.attempts,
      invoices: deps.invoices,
      verifier: deps.callbackVerifier,
      storeMetadata: deps.storeMetadata,
      updateInvoiceStatus: deps.updateInvoiceStatus,
      cancelTransaction: deps.cancelTransaction,
      urlSigner: deps.urlSigner,
      events: deps.events,
      lifecycle: this.lifecycle,
    });
    this.tokenCallbackHandlers = new TokenCallbackHandlers({
      config: deps.config,
      pipeline: deps.tokenCallbackPipeline,
      failPendingEnrollment: deps.failPendingTokenEnrollment,
      restoreCancellingToken: deps.restoreCancellingToken,
    });
  }

  async handleRefund(
    incoming: HttpRequestInfo,
    transactionId: number,
    authorize: () => boolean | Promise<boolean> = () => false,
  ): Promise<HttpResult> {
    const request = this.withClientIp(incoming);
    return this.lifecycle.handleRefund(request, transactionId, authorize);
  }
  async handleTransactionStatus(
    incoming: HttpRequestInfo,
    merchantRef: string,
    authorize: () => boolean | Promise<boolean> = () => true,
  ): Promise<HttpResult> {
    const request = this.withClientIp(incoming);

    if (await this.lifecycle.statusRateLimitExceeded(request)) {
      return json({ message: 'Too many status requests. Try again later.' }, 429);
    }

    if (!(await authorize())) {
      return json({ message: 'Unauthorized to read this transaction.' }, 403);
    }

    const transaction = await this.transactions.findByRef(merchantRef);

    if (!transaction) {
      return json({ message: 'Transaction not found.' }, 404);
    }

    const error = callbackErrorFrom(await this.readableAttempt(transaction.id));

    return json({
      ref: transaction.merchant_ref,
      status: transaction.status,
      amount: fromCents(transaction.amount_cents),
      messageType: transaction.message_type,
      detail: error?.customerMessage ?? null,
      error,
    });
  }
  private async readableAttempt(transactionId: number): Promise<TransactionAttemptRecord | null> {
    try {
      return await this.attempts.currentByTransaction(transactionId);
    } catch {
      return null;
    }
  }

  async handleRetryPayment(incoming: HttpRequestInfo): Promise<HttpResult> {
    const request = this.withClientIp(incoming);
    return this.lifecycle.handleRetryPayment(request);
  }
  async handleCancel(incoming: HttpRequestInfo): Promise<HttpResult> {
    const request = this.withClientIp(incoming);
    return this.lifecycle.handleCancel(request);
  }
  signedRetryUrl(transactionId: number): string {
    return this.lifecycle.signedRetryUrl(transactionId);
  }

  async handlePayment(incoming: HttpRequestInfo): Promise<HttpResult> {
    const request = this.withClientIp(incoming);
    const validation = this.incomingPaymentValidation(request.body);

    if (!validation.valid) {
      return invalidData(validation.errors);
    }

    if (await this.isDuplicateSubmission(request.body)) {
      return redirect('/');
    }

    try {
      return this.renderPaymentForm(
        (await this.paymentContexts.resolve(request)).requirePaymentRequest(),
      );
    } catch (error) {
      return guardErrorResult(error);
    }
  }

  async handlePaymentIntent(incoming: HttpRequestInfo): Promise<HttpResult> {
    const request = this.withClientIp(incoming);
    const validation = this.incomingPaymentValidation(request.body);

    if (!validation.valid) {
      return invalidData(validation.errors);
    }

    try {
      const paymentRequest = (await this.paymentContexts.resolve(request)).requirePaymentRequest();
      const fields = paymentRequestToFormFields(paymentRequest);

      return json({
        action: buildGatewayFormAction(this.manager, fields),
        fields,
        ref: paymentRequest.merchantRef,
      });
    } catch (error) {
      return guardErrorResult(error);
    }
  }

  async handleCallback(incoming: HttpRequestInfo): Promise<HttpResult> {
    const request = this.withClientIp(incoming);
    return this.callbackHandlers.handle(request);
  }

  async handleTokenCallback(incoming: HttpRequestInfo): Promise<HttpResult> {
    return this.tokenCallbackHandlers.handle(this.withClientIp(incoming));
  }

  async handleSandbox(incoming: HttpRequestInfo): Promise<HttpResult> {
    const request = this.withClientIp(incoming);
    return this.sandboxHandlers.handleSandbox(request);
  }

  handleCountries(): HttpResult {
    return this.sandboxHandlers.handleCountries();
  }

  private incomingPaymentValidation(body: Record<string, unknown>): PaymentValidationResult {
    const { paymentValidation, transactionCode } = this.config;
    return validatePaymentInput(body, paymentValidation, transactionCode);
  }

  private async isDuplicateSubmission(body: Record<string, unknown>): Promise<boolean> {
    const merchantRef = body.merchantRef;
    const merchantSession = body.merchantSession;

    if (typeof merchantRef !== 'string' || typeof merchantSession !== 'string') {
      return false;
    }

    const existing = await this.transactions.findByRefAndSession(merchantRef, merchantSession);

    return existing !== null && ['completed', 'failed', 'pending'].includes(existing.status);
  }

  private renderPaymentForm(paymentRequest: PaymentRequest): HttpResult {
    const fields = paymentRequestToFormFields(paymentRequest);

    return html(
      renderAutoSubmitForm(
        buildGatewayFormAction(this.manager, fields),
        fields,
        'SISP - Redirecting to payment',
      ),
    );
  }

  private withClientIp(request: HttpRequestInfo): HttpRequestInfo {
    const resolved = this.config.security.clientIp?.(request);
    const ip = resolved ? resolved : request.ip;

    return ip === request.ip ? request : { ...request, ip };
  }
}
