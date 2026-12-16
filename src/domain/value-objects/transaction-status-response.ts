import { TransactionStatus } from '../enums/transaction-status';

export interface TransactionStatusResponse {
  readonly result: boolean;
  readonly transactionSuccess: boolean;
  readonly transactionStatusDescription: string;
  readonly message: string;
  readonly raw: Readonly<Record<string, unknown>>;
}

export function transactionStatusResponseFrom(
  data: Record<string, unknown>,
): TransactionStatusResponse {
  return Object.freeze({
    result: data.result === true && typeof data.transactionSuccess === 'boolean',
    transactionSuccess: data.transactionSuccess === true,
    transactionStatusDescription: String(data.transactionStatusDescription ?? ''),
    message: String(data.msg ?? ''),
    raw: Object.freeze({ ...data }),
  });
}

export function paymentStatusOf(response: TransactionStatusResponse): TransactionStatus {
  if (!response.result) {
    return TransactionStatus.Pending;
  }

  return response.transactionSuccess ? TransactionStatus.Completed : TransactionStatus.Failed;
}
