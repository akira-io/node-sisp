import { serviceEntityCode, serviceReferenceNumber } from '../../domain/service-payment-reference';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import type { PaymentRequestData } from '../../domain/value-objects/payment-request-data';
import type { TransactionRecord } from '../../infrastructure/storage/knex/records';
import type { BuildRequestPayloadAction } from './build-request-payload';
import type { ResolveRetryTokenAction } from './resolve-retry-token';

const FALLBACK_POSTAL_CODE = '0000';

export class RetryPaymentAction {
  constructor(
    private readonly buildRequestPayload: BuildRequestPayloadAction,
    private readonly retryToken: ResolveRetryTokenAction,
  ) {}

  async handle(
    transaction: TransactionRecord,
    rotateMerchantSession = true,
  ): Promise<PaymentRequest> {
    const token = await this.retryToken.handle(transaction);

    return this.buildRequestPayload.handle(this.extract(transaction, rotateMerchantSession, token));
  }

  isTokenUsable(transaction: TransactionRecord): Promise<boolean> {
    return this.retryToken.isUsable(transaction);
  }

  private extract(
    transaction: TransactionRecord,
    rotateMerchantSession: boolean,
    token: string,
  ): PaymentRequestData {
    return {
      amount: transaction.amount,
      merchantRef: transaction.merchant_ref,
      merchantSession: rotateMerchantSession ? null : transaction.merchant_session,
      timeStamp: null,
      currency: transaction.currency,
      transactionCode: transaction.transaction_code,
      token,
      entityCode:
        transaction.entity_code ?? serviceEntityCode(storedField(transaction, 'entityCode')) ?? '',
      referenceNumber:
        transaction.reference_number ??
        serviceReferenceNumber(storedField(transaction, 'referenceNumber')) ??
        '',
      locale: transaction.locale,
      customerEmail: transaction.customer_email,
      customerCountry: transaction.customer_country,
      customerCity: transaction.customer_city,
      customerAddress: transaction.customer_address,
      customerPostalCode: transaction.customer_postal_code || FALLBACK_POSTAL_CODE,
      customerPhone: transaction.customer_phone,
    };
  }
}

function storedField(transaction: TransactionRecord, field: string): string {
  const payload = transaction.payload;

  if (typeof payload !== 'object' || payload === null) {
    return '';
  }

  const value = (payload as Record<string, unknown>)[field];

  return typeof value === 'string' ? value : '';
}
