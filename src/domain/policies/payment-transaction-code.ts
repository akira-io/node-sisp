import { isTokenLifecycleTransactionCode } from '../enums/transaction-code';
import { UnsupportedTokenLifecyclePaymentError } from '../errors/exceptions';

export function assertPaymentTransactionCode(code: string): string {
  if (isTokenLifecycleTransactionCode(code)) {
    throw new UnsupportedTokenLifecyclePaymentError();
  }

  return code;
}
