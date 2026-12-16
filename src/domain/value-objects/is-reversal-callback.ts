import { MessageType } from '../enums/message-type';
import { RefundTransactionCode } from '../enums/transaction-code';

export function isReversalCallback(callback: {
  messageType: string | null;
  transactionCode: string;
  transactionCodeProvided: boolean;
}): boolean {
  return (
    callback.messageType === MessageType.TotalReversal ||
    (callback.transactionCodeProvided &&
      (callback.transactionCode === RefundTransactionCode.TotalReversal ||
        callback.transactionCode === RefundTransactionCode.PartialReversal))
  );
}
