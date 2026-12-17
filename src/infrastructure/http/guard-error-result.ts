import {
  BlacklistedIdentifierError,
  IdempotencyKeyReusedError,
  InvalidServicePaymentReferenceError,
  PaymentIntentAlreadyProcessingError,
  PaymentRetryLimitExceededError,
  RateLimitExceededError,
} from '../../domain/errors/exceptions';
import { type HttpResult, json } from './results';

const GUARD_ERROR_STATUSES: ReadonlyArray<readonly [new (...args: never[]) => Error, number]> = [
  [BlacklistedIdentifierError, 403],
  [RateLimitExceededError, 429],
  [PaymentIntentAlreadyProcessingError, 409],
  [IdempotencyKeyReusedError, 409],
  [PaymentRetryLimitExceededError, 409],
  [InvalidServicePaymentReferenceError, 400],
];

export function guardErrorResult(error: unknown): HttpResult {
  const guard = GUARD_ERROR_STATUSES.find(([errorClass]) => error instanceof errorClass);

  if (guard === undefined || !(error instanceof Error)) {
    throw error;
  }

  return json({ message: error.message }, guard[1]);
}
