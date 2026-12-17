import { isReversalMessageType, MessageType } from '../enums/message-type';
import { RefundTransactionCode } from '../enums/transaction-code';

interface ReversalCallbackFields {
  messageType: string | null;
  transactionCode: string;
  transactionCodeProvided: boolean;
}

export function isReversalCallback(callback: ReversalCallbackFields): boolean {
  return (
    (callback.messageType !== null && isReversalMessageType(callback.messageType)) ||
    (callback.transactionCodeProvided &&
      (callback.transactionCode === RefundTransactionCode.TotalReversal ||
        callback.transactionCode === RefundTransactionCode.PartialReversal))
  );
}

export function isTotalReversalCallback(callback: ReversalCallbackFields): boolean {
  return (
    callback.messageType === MessageType.TotalReversal &&
    (!callback.transactionCodeProvided ||
      callback.transactionCode === RefundTransactionCode.TotalReversal)
  );
}
