import type { TransactionAttemptRecord } from '../records';
import type { PaymentRequest } from './payment-request';

/** The operation requested by the merchant, not the payment outcome. */
export interface PaymentOperation {
  readonly transactionCode: string;
  readonly tokenized: boolean;
}

export function paymentRequestOperation(
  request: Pick<PaymentRequest, 'transactionCode' | 'token'>,
): PaymentOperation {
  return { transactionCode: request.transactionCode, tokenized: request.token !== '' };
}

export function paymentAttemptOperation(
  attempt: Pick<TransactionAttemptRecord, 'merchant_ref' | 'merchant_session' | 'payload'>,
): PaymentOperation | null {
  const { payload } = attempt;
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('merchantRef' in payload) ||
    payload.merchantRef !== attempt.merchant_ref ||
    !('merchantSession' in payload) ||
    payload.merchantSession !== attempt.merchant_session ||
    !('transactionCode' in payload) ||
    typeof payload.transactionCode !== 'string' ||
    !('token' in payload) ||
    typeof payload.token !== 'string'
  ) {
    return null;
  }

  return paymentRequestOperation({
    transactionCode: payload.transactionCode,
    token: payload.token,
  });
}
