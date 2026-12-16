import type { SispStorage } from '../../core/contracts/storage';
import { TransactionStatus } from '../../domain/enums/transaction-status';
import { TransactionNotFoundError } from '../../domain/errors/exceptions';
import {
  paymentStatusOf,
  type TransactionStatusResponse,
} from '../../domain/value-objects/transaction-status-response';
import type { SispManager } from '../../infrastructure/drivers/sisp-manager';
import { runWithLogSource } from '../../infrastructure/storage/knex/log-context';
import {
  type TransactionRecord,
  transactionPayloadRecord,
} from '../../infrastructure/storage/knex/records';
import type { SispEventEmitter } from '../events';
import { UpdateInvoiceStatusAction } from './update-invoice-status';

export class ReconcileTransactionStatusAction {
  constructor(
    private readonly manager: SispManager,
    private readonly storage: SispStorage,
    private readonly events: SispEventEmitter,
  ) {}

  async handle(transaction: TransactionRecord): Promise<TransactionRecord> {
    if (transaction.status !== TransactionStatus.Pending) {
      return transaction;
    }

    let response: TransactionStatusResponse;

    try {
      response = await this.manager.driver().queryTransactionStatus(transaction.merchant_ref);
    } catch {
      return transaction;
    }

    return this.applyResponse(transaction, response);
  }

  async applyResponse(
    transaction: TransactionRecord,
    response: TransactionStatusResponse,
  ): Promise<TransactionRecord> {
    // Do not treat absent or ambiguous provider flags as a confirmed result.
    if (
      transaction.status !== TransactionStatus.Pending ||
      response.raw.result !== true ||
      typeof response.raw.transactionSuccess !== 'boolean'
    ) {
      return transaction;
    }

    const { record, changed } = await this.storage.transaction(async (tx) => {
      const current = await tx.transactions.findByIdForUpdate(transaction.id);
      if (current === null) {
        throw new TransactionNotFoundError(`Transaction ${transaction.id} not found.`);
      }
      if (
        current.status !== TransactionStatus.Pending ||
        current.merchant_ref !== transaction.merchant_ref ||
        current.merchant_session !== transaction.merchant_session
      ) {
        return { record: current, changed: false };
      }

      const record = await runWithLogSource('reconciliation', () =>
        tx.transactions.update(current.id, {
          status: paymentStatusOf(response),
          merchant_response: response.transactionStatusDescription || response.message,
          payload: {
            ...transactionPayloadRecord(current),
            transaction_status_response: response.raw,
          },
        }),
      );
      await new UpdateInvoiceStatusAction(tx.invoices).handle(record);
      return { record, changed: true };
    });

    if (changed) {
      this.events.emit('transaction:reconciled', { transaction: record });
    }

    return record;
  }
}
