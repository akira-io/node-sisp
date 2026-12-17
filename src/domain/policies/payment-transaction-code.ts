import { isTokenLifecycleTransactionCode } from '../enums/transaction-code';
import { UnsupportedTokenLifecyclePaymentError } from '../errors/exceptions';

const TOKEN_LIFECYCLE_CONFIG_MESSAGE =
  'transactionCode 5 and 7 are token operations; configure 1, 2, 3 or 6 and use sisp.tokens.';

export function assertPaymentTransactionCode(code: string): string {
  if (isTokenLifecycleTransactionCode(code)) {
    throw new UnsupportedTokenLifecyclePaymentError(TOKEN_LIFECYCLE_CONFIG_MESSAGE);
  }

  return code;
}
