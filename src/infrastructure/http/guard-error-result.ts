import {
  BlacklistedIdentifierError,
  IdempotencyKeyReusedError,
  InvalidServicePaymentReferenceError,
  PaymentIntentAlreadyProcessingError,
  PaymentRetryLimitExceededError,
  RateLimitExceededError,
  StoredTokenLimitExceededError,
  StoredTokenUnavailableError,
  UnsupportedTokenLifecyclePaymentError,
} from '../../domain/errors/exceptions';
import { serviceReferenceErrors } from '../../domain/service-payment-reference';
import { type HttpResult, invalidData, json } from './results';

const GUARD_ERROR_STATUSES: ReadonlyArray<readonly [new (...args: never[]) => Error, number]> = [
  [UnsupportedTokenLifecyclePaymentError, 400],
  [BlacklistedIdentifierError, 403],
  [RateLimitExceededError, 429],
  [PaymentIntentAlreadyProcessingError, 409],
  [IdempotencyKeyReusedError, 409],
  [PaymentRetryLimitExceededError, 409],
  [StoredTokenUnavailableError, 409],
  [StoredTokenLimitExceededError, 409],
];

export function guardErrorResult(error: unknown): HttpResult {
  if (error instanceof InvalidServicePaymentReferenceError) {
    return invalidData(serviceReferenceErrors(error.invalidFields, error.transactionCode));
  }

  for (const [errorClass, status] of GUARD_ERROR_STATUSES) {
    if (error instanceof errorClass) {
      return json({ message: error.message }, status);
    }
  }

  throw error;
}
