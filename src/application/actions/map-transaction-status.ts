import {
  isErrorMessageType,
  isReversalMessageType,
  isSuccessMessageType,
  isTokenLifecycleMessageType,
} from '../../domain/enums/message-type';
import { TransactionStatus } from '../../domain/enums/transaction-status';

export function mapTransactionStatus(messageType: string | null | undefined): TransactionStatus {
  if (
    messageType == null ||
    isTokenLifecycleMessageType(messageType) ||
    isReversalMessageType(messageType)
  ) {
    return TransactionStatus.Pending;
  }

  if (isSuccessMessageType(messageType)) {
    return TransactionStatus.Completed;
  }

  if (isErrorMessageType(messageType)) {
    return TransactionStatus.Failed;
  }

  return TransactionStatus.Pending;
}
