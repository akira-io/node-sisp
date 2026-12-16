import { isTokenLifecycleMessageType } from '../enums/message-type';
import { TransactionCode } from '../enums/transaction-code';
import type { CallbackPayload } from './callback-payload';

export function isTokenLifecycleCallback(payload: CallbackPayload): boolean {
  return (
    isTokenLifecycleMessageType(payload.messageType) ||
    (payload.transactionCodeProvided &&
      (payload.transactionCode === TransactionCode.EnrollmentRequest ||
        payload.transactionCode === TransactionCode.TokenCancel))
  );
}
