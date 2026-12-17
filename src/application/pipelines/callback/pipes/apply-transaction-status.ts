import type { CallbackPipe } from '../../../../core/contracts/pipes';
import type { SispStorage, SispStorageTx } from '../../../../core/contracts/storage';
import { MessageType } from '../../../../domain/enums/message-type';
import { TransactionStatus } from '../../../../domain/enums/transaction-status';
import { TransactionNotFoundError } from '../../../../domain/errors/exceptions';
import type { CallbackPayload } from '../../../../domain/value-objects/callback-payload';
import { runWithLogSource } from '../../../../infrastructure/storage/knex/log-context';
import {
  attemptChangesFromCallback,
  shouldPropagateAttemptToTransaction,
} from '../../../../infrastructure/storage/knex/models/transaction-attempt';
import {
  type TransactionAttemptRecord,
  type TransactionRecord,
  transactionPayloadRecord,
} from '../../../../infrastructure/storage/knex/records';
import { isUniqueConstraintError } from '../../../../support/database-errors';
import { mapTransactionStatus } from '../../../actions/map-transaction-status';
import type { CallbackContext } from '../callback-context';

export class ApplyTransactionStatus implements CallbackPipe {
  constructor(private readonly storage: SispStorage) {}

  async handle(context: CallbackContext, next: () => Promise<void>): Promise<void> {
    const payload = context.payload;
    const status = mapTransactionStatus(payload.messageType);

    const result = await this.storage.transaction(async (tx) => {
      const lockedAttempt =
        (await tx.transactionAttempts.findByRefAndSessionForUpdate(
          payload.merchantRef,
          payload.merchantSession,
        )) ?? (await this.backfillLegacyAttempt(tx, context));

      if (lockedAttempt === null) {
        return {
          attempt: context.requireAttempt(),
          transaction: context.requireTransaction(),
          propagated: false,
          replay: false,
        };
      }

      const lockedTransaction = await tx.transactions.findByIdForUpdate(
        lockedAttempt.transaction_id,
      );

      if (lockedTransaction === null) {
        throw new TransactionNotFoundError(
          `No transaction found for merchantRef ${payload.merchantRef}.`,
        );
      }

      if (
        lockedTransaction.status === TransactionStatus.Refunded ||
        isReplayCallback(lockedAttempt, payload, status)
      ) {
        return {
          attempt: lockedAttempt,
          transaction: lockedTransaction,
          propagated: false,
          replay: true,
        };
      }

      const updatedAttempt = await tx.transactionAttempts.update(
        lockedAttempt.id,
        attemptChangesFromCallback(payload, status),
      );

      if (!shouldPropagateAttemptToTransaction(updatedAttempt, status)) {
        return {
          attempt: updatedAttempt,
          transaction: lockedTransaction,
          propagated: false,
          replay: false,
        };
      }

      const updatedTransaction = await runWithLogSource('callback', () =>
        tx.transactions.update(lockedTransaction.id, {
          merchant_session: updatedAttempt.merchant_session,
          transaction_id: String(payload.transactionID),
          message_type: payload.messageType,
          merchant_response: payload.merchantResponse,
          response_code: payload.merchantRespCp,
          fingerprint: payload.fingerprint,
          ...callbackPayloadChanges(lockedTransaction, updatedAttempt, payload),
          status,
        }),
      );

      return {
        attempt: updatedAttempt,
        transaction: updatedTransaction,
        propagated: true,
        replay: false,
      };
    });

    context.attempt = result.attempt;
    context.transaction = result.transaction;
    context.transactionStatusPropagated = result.propagated;
    context.replay = result.replay;

    if (!result.propagated) {
      await next();

      return;
    }

    await next();
  }

  private async backfillLegacyAttempt(
    tx: SispStorageTx,
    context: CallbackContext,
  ): Promise<TransactionAttemptRecord | null> {
    if (context.attempt !== null) {
      return null;
    }

    const legacy = await tx.transactions.findByRefAndSessionForUpdate(
      context.payload.merchantRef,
      context.payload.merchantSession,
    );

    if (legacy === null) {
      throw new TransactionNotFoundError(
        `No transaction found for merchantRef ${context.payload.merchantRef}.`,
      );
    }

    try {
      return await tx.transactionAttempts.createFromTransaction(legacy);
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      return tx.transactionAttempts.findByRefAndSessionForUpdate(
        context.payload.merchantRef,
        context.payload.merchantSession,
      );
    }
  }
}

function isReplayCallback(
  attempt: TransactionAttemptRecord,
  payload: CallbackPayload,
  status: TransactionStatus,
): boolean {
  if (attempt.gateway_transaction_id === null) {
    return false;
  }

  if (
    attempt.status === TransactionStatus.Completed ||
    attempt.status === TransactionStatus.Refunded
  ) {
    return true;
  }

  return attempt.status === status || sameGatewayCallback(attempt, payload);
}

function sameGatewayCallback(attempt: TransactionAttemptRecord, payload: CallbackPayload): boolean {
  return (
    attempt.gateway_transaction_id === String(payload.transactionID) &&
    attempt.message_type === payload.messageType
  );
}

function callbackPayloadChanges(
  transaction: TransactionRecord,
  attempt: TransactionAttemptRecord,
  callback: CallbackPayload,
): { payload?: Record<string, unknown> } {
  const current = transactionPayloadRecord(transaction);
  const receipt = hasProviderReceipt(callback);
  const clearReceipt =
    'client_receipt' in current && transaction.merchant_session !== attempt.merchant_session;
  const dcc = callback.messageType === MessageType.Purchase ? callback.dcc : undefined;

  if (!receipt && !clearReceipt && dcc === undefined) {
    return {};
  }

  const payload = { ...current };
  if (receipt) {
    payload.client_receipt = callback.clientReceipt;
  } else if (clearReceipt) {
    delete payload.client_receipt;
  }
  if (dcc !== undefined) {
    payload.unverified_dcc = dcc;
  }

  return { payload };
}

function hasProviderReceipt(payload: CallbackPayload): boolean {
  return (
    payload.clientReceipt.trim() !== '' &&
    (payload.messageType === MessageType.ServicePayment ||
      payload.messageType === MessageType.PhoneRecharge)
  );
}
