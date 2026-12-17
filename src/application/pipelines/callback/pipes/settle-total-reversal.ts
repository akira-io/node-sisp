import type { CredentialsResolver } from '../../../../core/contracts/credentials-resolver';
import type { CallbackPipe } from '../../../../core/contracts/pipes';
import type { SispStorage, TransactionRepository } from '../../../../core/contracts/storage';
import {
  type CallbackRejectionReason,
  CallbackRejectionReasons,
} from '../../../../domain/enums/callback-rejection-reason';
import { RefundSubmissionStatus } from '../../../../domain/enums/refund-submission-status';
import { RefundTransactionCode } from '../../../../domain/enums/transaction-code';
import { TransactionStatus } from '../../../../domain/enums/transaction-status';
import { TransactionNotFoundError } from '../../../../domain/errors/exceptions';
import type { CallbackPayload } from '../../../../domain/value-objects/callback-payload';
import { isTotalReversalCallback } from '../../../../domain/value-objects/is-reversal-callback';
import { transactionForOutput } from '../../../../domain/value-objects/transaction-output';
import { runWithLogSource } from '../../../../infrastructure/storage/knex/log-context';
import { nowIso, type TransactionRecord } from '../../../../infrastructure/storage/knex/records';
import { toThousandths } from '../../../../support/sisp-amount';
import {
  payloadWithRefundChanges,
  type RefundEntry,
  refundEntries,
  refundEntryAmount,
  refundEntryRequest,
} from '../../../actions/refund-entries';
import type { SispEventEmitter } from '../../../events';
import type { CallbackContext } from '../callback-context';

type Settlement =
  | { kind: 'settled'; transaction: TransactionRecord; refund: RefundEntry }
  | { kind: 'replay'; transaction: TransactionRecord }
  | { kind: 'rejected'; transaction: TransactionRecord; reason: CallbackRejectionReason };

export class SettleTotalReversal implements CallbackPipe {
  constructor(
    private readonly storage: SispStorage,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly events: SispEventEmitter,
  ) {}

  async handle(context: CallbackContext, next: () => Promise<void>): Promise<void> {
    if (!isTotalReversalCallback(context.payload)) {
      await next();

      return;
    }

    context.transactionStatusPropagated = false;

    const settlement = await this.storage.transaction(async (tx) => {
      const locked = await tx.transactions.findByIdForUpdate(context.requireTransaction().id);

      if (locked === null) {
        throw new TransactionNotFoundError(
          `No transaction found for merchantRef ${context.payload.merchantRef}.`,
        );
      }

      return settle(
        tx.transactions,
        locked,
        context.payload,
        this.credentialsResolver.resolve().posId,
      );
    });

    context.transaction = settlement.transaction;

    if (settlement.kind === 'replay') {
      context.replay = true;

      return;
    }

    if (settlement.kind === 'rejected') {
      context.fail(settlement.reason);

      return;
    }

    context.settledStatus = TransactionStatus.Refunded;
    this.events.emit('transaction:refunded', {
      transaction: transactionForOutput(settlement.transaction),
      amount: toThousandths(refundEntryAmount(settlement.refund)) / 1000,
      reason: typeof settlement.refund.reason === 'string' ? settlement.refund.reason : '',
    });
  }
}

async function settle(
  transactions: TransactionRepository,
  transaction: TransactionRecord,
  payload: CallbackPayload,
  posId: string,
): Promise<Settlement> {
  const refund = refundEntries(transaction).find((entry) => isTotalReversalOf(entry, payload));
  const confirmed = refund?.submissionStatus === RefundSubmissionStatus.Confirmed;

  if (confirmed && transaction.status === TransactionStatus.Refunded) {
    return { kind: 'replay', transaction };
  }

  if (refund === undefined || confirmed || transaction.status !== TransactionStatus.Completed) {
    return { kind: 'rejected', transaction, reason: CallbackRejectionReasons.UnmatchedReversal };
  }

  if (!belongsToPos(transaction, refundEntryRequest(refund), posId)) {
    return { kind: 'rejected', transaction, reason: CallbackRejectionReasons.DetailsMismatch };
  }

  if (!matchesRequest(refundEntryRequest(refund), payload)) {
    return { kind: 'rejected', transaction, reason: CallbackRejectionReasons.DetailsMismatch };
  }

  const settledAt = nowIso();
  const updated = await runWithLogSource('callback', () =>
    transactions.update(transaction.id, {
      status: TransactionStatus.Refunded,
      refunded_at: settledAt,
      payload: payloadWithRefundChanges(transaction, refund, {
        submissionStatus: RefundSubmissionStatus.Confirmed,
        confirmedAt: settledAt,
        gatewayMessageId: payload.messageID,
      }),
    }),
  );

  return { kind: 'settled', transaction: updated, refund };
}

function isTotalReversalOf(refund: RefundEntry, payload: CallbackPayload): boolean {
  const request = refundEntryRequest(refund);

  return (
    request.transactionCode === RefundTransactionCode.TotalReversal &&
    request.merchantRef === payload.merchantRef &&
    request.merchantSession === payload.merchantSession
  );
}

function belongsToPos(
  transaction: TransactionRecord,
  request: Record<string, unknown>,
  posId: string,
): boolean {
  return (
    (transaction.pos_id == null || transaction.pos_id === posId) && String(request.posID) === posId
  );
}

function matchesRequest(request: Record<string, unknown>, payload: CallbackPayload): boolean {
  return (
    (!payload.posIDProvided || payload.posID === String(request.posID)) &&
    (!payload.currencyProvided || payload.currency === String(request.currency)) &&
    (!payload.amountProvided || sameAmount(request.amount, payload.amount))
  );
}

function sameAmount(expected: unknown, received: string | number): boolean {
  if (typeof expected !== 'number' && typeof expected !== 'string') {
    return false;
  }

  try {
    return toThousandths(expected) === toThousandths(received);
  } catch {
    return false;
  }
}
