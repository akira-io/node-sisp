export const CallbackRejectionReasons = {
  UnsupportedReversal: 'unsupported_reversal_callback',
  UnmatchedReversal: 'unmatched_reversal_callback',
  InvalidFingerprint: 'invalid_callback_fingerprint',
  UnsupportedTokenLifecycle: 'unsupported_token_lifecycle',
  DetailsMismatch: 'callback_details_mismatch',
  Replayed: 'callback_replayed',
  UnknownTransaction: 'unknown_transaction',
  ExpectedPaymentMissing: 'expected_payment_missing',
  UserCancelled: 'user_cancelled',
  UnknownTokenRequest: 'unknown_token_request',
  TokenAlreadyEnrolled: 'token_already_enrolled',
  UnsupportedTokenCallback: 'unsupported_token_callback',
} as const;

export type CallbackRejectionReason =
  (typeof CallbackRejectionReasons)[keyof typeof CallbackRejectionReasons];

const ALL: readonly string[] = Object.values(CallbackRejectionReasons);

export function isCallbackRejectionReason(value: unknown): value is CallbackRejectionReason {
  return typeof value === 'string' && ALL.includes(value);
}
