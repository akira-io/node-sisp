import type { TransactionRepository } from '../../core/contracts/storage';
import { CallbackRejectionReasons } from '../../domain/enums/callback-rejection-reason';
import { TransactionStatus } from '../../domain/enums/transaction-status';
import { TransactionStateError } from '../../domain/errors/exceptions';
import { transactionForOutput } from '../../domain/value-objects/transaction-output';
import { runWithLogSource } from '../../infrastructure/storage/knex/log-context';
import { nowIso, type TransactionRecord } from '../../infrastructure/storage/knex/records';
import type { SispEventEmitter } from '../events';

const NOT_CANCELLABLE: readonly TransactionStatus[] = [
  TransactionStatus.Completed,
  TransactionStatus.Cancelled,
  TransactionStatus.Refunded,
];

export class CancelTransactionAction {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly events: SispEventEmitter,
  ) {}

  async handle(
    transaction: TransactionRecord,
    reason: string = CallbackRejectionReasons.UserCancelled,
  ): Promise<TransactionRecord> {
    if (NOT_CANCELLABLE.includes(transaction.status)) {
      throw new TransactionStateError(
        `Transaction with status '${transaction.status}' cannot be cancelled.`,
      );
    }

    const cancelled = await runWithLogSource('cancel', () =>
      this.transactions.update(transaction.id, {
        status: TransactionStatus.Cancelled,
        message_type: 'cancelled',
        merchant_response: reason,
        cancelled_at: nowIso(),
      }),
    );

    this.events.emit('transaction:cancelled', {
      transaction: transactionForOutput(cancelled),
      reason,
    });

    return cancelled;
  }
}
