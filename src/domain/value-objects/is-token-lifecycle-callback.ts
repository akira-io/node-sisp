import { isTokenLifecycleMessageType } from '../enums/message-type';
import { isTokenLifecycleTransactionCode } from '../enums/transaction-code';
import type { CallbackPayload } from './callback-payload';

export function isTokenLifecycleCallback(payload: CallbackPayload): boolean {
  return (
    isTokenLifecycleMessageType(payload.messageType) ||
    (payload.transactionCodeProvided && isTokenLifecycleTransactionCode(payload.transactionCode))
  );
}
