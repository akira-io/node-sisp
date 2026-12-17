import type { PaymentPipe } from '../../../../core/contracts/pipes';
import type { SispStorage } from '../../../../core/contracts/storage';
import {
  DuplicatePaymentIdentifierError,
  SispError,
  UnableToGenerateUniquePaymentIdentifiersError,
} from '../../../../domain/errors/exceptions';
import { serviceReference } from '../../../../domain/service-payment-reference';
import {
  customerDataFrom,
  customerDataToRecord,
} from '../../../../domain/value-objects/customer-data';
import { paymentRequestOperation } from '../../../../domain/value-objects/payment-operation';
import {
  storedPaymentRequest,
  storedPaymentRequestFields,
} from '../../../../domain/value-objects/payment-request';
import { transactionItemCollection } from '../../../../domain/value-objects/transaction-item-data';
import { runWithLogSource } from '../../../../infrastructure/storage/knex/log-context';
import type { TransactionRecord } from '../../../../infrastructure/storage/knex/records';
import { isUniqueConstraintError, sleep } from '../../../../support/database-errors';
import type { BuildRequestPayloadAction } from '../../../actions/build-request-payload';
import type { ResolvedSispConfig } from '../../../config';
import { SispSideEffects } from '../../../side-effects';
import type { PaymentContext } from '../payment-context';

export class PersistTransaction implements PaymentPipe {
  constructor(
    private readonly config: ResolvedSispConfig,
    private readonly storage: SispStorage,
    private readonly buildRequestPayload: BuildRequestPayloadAction,
  ) {}

  async handle(context: PaymentContext, next: () => Promise<void>): Promise<void> {
    const maxAttempts = Math.max(1, this.config.identifierGeneration.maxAttempts);
    let transaction: TransactionRecord | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        transaction = await this.persist(context);
        break;
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }

        if (attempt >= maxAttempts) {
          throw new UnableToGenerateUniquePaymentIdentifiersError(maxAttempts);
        }

        await sleep(this.config.identifierGeneration.collisionRetrySleepMs);
        context.paymentRequest = this.buildRequestPayload.handle(context.data);
      }
    }

    if (transaction === null) {
      throw new DuplicatePaymentIdentifierError('Unable to persist SISP payment identifiers.');
    }

    context.transaction = transaction;

    try {
      await this.storage.invoices.createForTransaction(transaction);
    } catch (error) {
      try {
        this.config.onSideEffectError?.(SispSideEffects.CreateInvoiceStub, error);
      } catch {}
    }

    await next();
  }

  private async persist(context: PaymentContext): Promise<TransactionRecord> {
    const paymentRequest = context.requirePaymentRequest();

    return this.storage.transaction(async (tx) => {
      const created = await tx.transactions.create({
        merchantRef: paymentRequest.merchantRef,
        merchantSession: paymentRequest.merchantSession,
        posId: paymentRequest.posID,
        amount: paymentRequest.amount,
        currency: paymentRequest.currency,
        transactionCode: paymentRequest.transactionCode,
        entityCode: serviceReference(
          'entityCode',
          paymentRequest.transactionCode,
          paymentRequest.entityCode,
        ),
        referenceNumber: serviceReference(
          'referenceNumber',
          paymentRequest.transactionCode,
          paymentRequest.referenceNumber,
        ),
        tokenized: paymentRequestOperation(paymentRequest).tokenized,
        tokenId: context.tokenId,
        payload: storedPaymentRequestFields(paymentRequest, context.tokenId),
        locale: paymentRequest.locale,
      });

      if ((created.token_id ?? null) !== context.tokenId) {
        throw new SispError(
          'The storage adapter did not store the token_id of the payment. Store NewTransaction.tokenId in transactions.create.',
        );
      }

      await tx.transactionAttempts.createForPayment(
        created,
        storedPaymentRequest(paymentRequest, context.tokenId),
      );

      const withCustomer = await runWithLogSource('customer-data', () =>
        tx.transactions.update(
          created.id,
          customerDataToRecord(customerDataFrom(context.request.body)),
        ),
      );

      await tx.transactionItems.createMany(
        created.id,
        transactionItemCollection(itemsFromBody(context.request.body)),
      );

      return withCustomer;
    });
  }
}

function itemsFromBody(body: Record<string, unknown>): readonly unknown[] {
  return Array.isArray(body.items) ? body.items : [];
}
