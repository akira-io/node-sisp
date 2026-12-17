import { TransactionCode } from '../enums/transaction-code';
import type { TransactionAttemptRecord, TransactionRecord } from '../records';
import type { PaymentRequest } from './payment-request';
import { storedRequestToken } from './stored-request-token';

export interface PaymentOperation {
  readonly transactionCode: string;
  readonly tokenized: boolean;
  readonly kind: PaymentOperationKind | null;
}

export const PaymentOperationKind = {
  Purchase: 'purchase',
  ServicePayment: 'service-payment',
  PhoneRecharge: 'phone-recharge',
  TokenPurchase: 'token-purchase',
  TokenServicePayment: 'token-service-payment',
  TokenRecharge: 'token-recharge',
} as const;

export type PaymentOperationKind = (typeof PaymentOperationKind)[keyof typeof PaymentOperationKind];

export function resolvePaymentOperation(
  transactionCode: string,
  tokenPresent: boolean,
): PaymentOperationKind | null {
  if (transactionCode === TransactionCode.ServicePayment) {
    return tokenPresent
      ? PaymentOperationKind.TokenServicePayment
      : PaymentOperationKind.ServicePayment;
  }

  if (transactionCode === TransactionCode.PhoneRecharge) {
    return tokenPresent ? PaymentOperationKind.TokenRecharge : PaymentOperationKind.PhoneRecharge;
  }

  if (transactionCode === TransactionCode.TokenPurchase) {
    return tokenPresent ? PaymentOperationKind.TokenPurchase : null;
  }

  if (transactionCode === TransactionCode.Purchase) {
    return tokenPresent ? null : PaymentOperationKind.Purchase;
  }

  return null;
}

export function paymentRequestOperation(
  request: Pick<PaymentRequest, 'transactionCode' | 'token'>,
): PaymentOperation {
  return operationFrom(request.transactionCode, request.token !== '');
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

export function transactionPaymentOperation(
  transaction: Pick<TransactionRecord, 'transaction_code' | 'tokenized' | 'payload'>,
): PaymentOperation | null {
  const transactionCode = transaction.transaction_code;

  if (transactionCode == null || transactionCode === '') {
    return null;
  }

  return operationFrom(
    transactionCode,
    transaction.tokenized || storedRequestToken(transaction.payload) !== '',
  );
}

function operationFrom(transactionCode: string, tokenPresent: boolean): PaymentOperation {
  return {
    transactionCode,
    tokenized: tokenPresent,
    kind: resolvePaymentOperation(transactionCode, tokenPresent),
  };
}
