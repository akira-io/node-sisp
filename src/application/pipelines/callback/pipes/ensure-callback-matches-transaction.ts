import type { CredentialsResolver } from '../../../../core/contracts/credentials-resolver';
import type { CallbackPipe } from '../../../../core/contracts/pipes';
import {
  type CallbackRejectionReason,
  CallbackRejectionReasons,
} from '../../../../domain/enums/callback-rejection-reason';
import { carriesServiceReference } from '../../../../domain/service-payment-reference';
import { storedServiceReference } from '../../../../domain/stored-service-reference';
import type { CallbackPayload } from '../../../../domain/value-objects/callback-payload';
import { isReversalCallback } from '../../../../domain/value-objects/is-reversal-callback';
import { transactionForOutput } from '../../../../domain/value-objects/transaction-output';
import type {
  TransactionAttemptRecord,
  TransactionRecord,
} from '../../../../infrastructure/storage/knex/records';
import { toThousandths } from '../../../../support/sisp-amount';
import type { FailTransactionAction } from '../../../actions/fail-transaction';
import type { ResolvedSispConfig } from '../../../config';
import type { SispEventEmitter } from '../../../events';
import type { CallbackContext } from '../callback-context';
import { echoesSentReference } from '../echoes-sent-reference';

export class EnsureCallbackMatchesTransaction implements CallbackPipe {
  constructor(
    private readonly config: ResolvedSispConfig,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly failTransaction: FailTransactionAction,
    private readonly events: SispEventEmitter,
  ) {}

  async handle(context: CallbackContext, next: () => Promise<void>): Promise<void> {
    if (isReversalCallback(context.payload)) {
      context.transactionStatusPropagated = false;
      context.fail(CallbackRejectionReasons.UnsupportedReversal);

      return;
    }

    const rejection = this.rejection(context);

    if (rejection !== null) {
      await this.reject(context, rejection);

      return;
    }

    await next();
  }

  private rejection(context: CallbackContext): CallbackRejectionReason | null {
    const transaction = context.requireTransaction();

    if (!this.matchesTransaction(transaction, context.attempt, context.payload)) {
      return CallbackRejectionReasons.DetailsMismatch;
    }

    if (!this.echoesStoredReference(transaction, context.payload)) {
      return CallbackRejectionReasons.ReferenceMismatch;
    }

    return null;
  }

  private async reject(context: CallbackContext, reason: CallbackRejectionReason): Promise<void> {
    const failed = await this.failTransaction.handle(
      context.requireTransaction(),
      context.payload,
      reason,
      context.attempt,
    );
    context.transactionStatusPropagated = failed.propagated;
    context.transaction = failed.transaction;

    if (failed.propagated) {
      this.events.emit('payment:failed', {
        transaction: transactionForOutput(context.requireTransaction()),
        payload: context.payload,
      });
    }

    context.fail(reason);
  }

  private matchesTransaction(
    transaction: TransactionRecord,
    attempt: TransactionAttemptRecord | null,
    payload: CallbackPayload,
  ): boolean {
    const identifiers = attempt ?? transaction;

    return (
      identifiers.merchant_ref === payload.merchantRef &&
      identifiers.merchant_session === payload.merchantSession &&
      (transaction.pos_id == null ||
        transaction.pos_id === this.credentialsResolver.resolve().posId) &&
      (!payload.amountProvided ||
        toThousandths(transaction.amount) === toThousandths(payload.amount)) &&
      (!payload.currencyProvided || transaction.currency === payload.currency) &&
      (!payload.transactionCodeProvided ||
        this.transactionCode(transaction) === payload.transactionCode) &&
      (!payload.posIDProvided || this.credentialsResolver.resolve().posId === payload.posID)
    );
  }

  private echoesStoredReference(transaction: TransactionRecord, payload: CallbackPayload): boolean {
    if (!carriesServiceReference(this.transactionCode(transaction))) {
      return true;
    }

    return echoesSentReference(
      {
        entityCode: storedServiceReference(transaction, 'entityCode'),
        referenceNumber: storedServiceReference(transaction, 'referenceNumber'),
      },
      payload,
    );
  }

  private transactionCode(transaction: TransactionRecord): string {
    const transactionCode = transaction.transaction_code ?? '';

    return transactionCode === '' ? this.config.transactionCode : transactionCode;
  }
}
