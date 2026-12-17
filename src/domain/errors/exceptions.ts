import { MERCHANT_IDENTIFIER_MAX_LENGTH } from '../../support/generators';
import { STORED_TOKEN_LIMIT_MESSAGES, type StoredTokenLimit } from '../enums/stored-token-limit';
import {
  TransactionCode,
  UNSUPPORTED_TOKEN_LIFECYCLE_PAYMENT_MESSAGE,
} from '../enums/transaction-code';
import { SERVICE_REFERENCE_LENGTHS } from '../service-payment-reference';
import { TOKEN_OWNER_REFERENCE_MAX_LENGTH } from '../value-objects/token-summary';

export class SispError extends Error {}

export class BlacklistedIdentifierError extends SispError {}

export class RateLimitExceededError extends SispError {}

export class TransactionNotFoundError extends SispError {}

export class TransactionStateError extends SispError {}

export class UnsupportedTokenLifecyclePaymentError extends TransactionStateError {
  constructor(message: string = UNSUPPORTED_TOKEN_LIFECYCLE_PAYMENT_MESSAGE) {
    super(message);
  }
}

export class TokenEncryptionKeyMissingError extends SispError {
  constructor() {
    super('Storing vinti4 tokens requires the storage to provide a current encryption key.');
  }
}

export class InvalidTokenCancellationError extends SispError {
  constructor(readonly invalidFields: readonly string[]) {
    super(
      `A token cancellation request requires an amount of 0 and a generated merchantRef and merchantSession of exactly ${MERCHANT_IDENTIFIER_MAX_LENGTH} characters each. Invalid fields: ${invalidFields.join(', ')}.`,
    );
  }
}

export class TokenCredentialsError extends SispError {
  constructor() {
    super(
      'Token enrollment and cancellation require the default credentials: the token callback verifies with them. Use the default Sisp instance.',
    );
  }
}

export class StoredTokenUnavailableError extends SispError {
  constructor(readonly tokenId: number) {
    super('The token is not available for this operation.');
  }
}

export class StoredTokenLimitExceededError extends SispError {
  constructor(
    readonly tokenId: number,
    readonly limit: StoredTokenLimit,
  ) {
    super(STORED_TOKEN_LIMIT_MESSAGES[limit]);
  }
}

export class InvalidStoredTokenPaymentError extends SispError {
  constructor(readonly errors: Readonly<Record<string, readonly string[]>>) {
    super(
      `The stored token payment is invalid. Invalid fields: ${Object.keys(errors).join(', ')}.`,
    );
  }
}

export class InvalidTokenEnrollmentError extends SispError {
  constructor(readonly invalidFields: readonly string[]) {
    super(
      `Token enrollment requires an ownerReference of 1 to ${TOKEN_OWNER_REFERENCE_MAX_LENGTH} characters, a minimumAmount between 0.01 and the configured maximum payment amount, and a generated merchantRef and merchantSession of exactly ${MERCHANT_IDENTIFIER_MAX_LENGTH} characters each. Invalid fields: ${invalidFields.join(', ')}.`,
    );
  }
}

export class DuplicatePaymentIdentifierError extends SispError {}

export class PaymentIntentAlreadyProcessingError extends SispError {
  constructor(readonly idempotencyKey: string) {
    super('Payment is already being processed.');
  }
}

export class IdempotencyKeyReusedError extends SispError {
  constructor(readonly idempotencyKey: string) {
    super('Idempotency key was already used for a different payment request.');
  }
}

export class UnableToGenerateUniquePaymentIdentifiersError extends SispError {
  constructor(readonly attempts: number) {
    super(`Unable to generate unique SISP payment identifiers after ${attempts} attempts.`);
  }
}

export class PaymentRetryLimitExceededError extends SispError {
  constructor(readonly attempts: number) {
    super(`Payment retry limit exceeded after ${attempts} attempts.`);
  }
}

export class MissingThreeDSecureDataError extends SispError {
  constructor(readonly missingFields: readonly string[]) {
    super(
      `3-D Secure payments require customer data. Missing fields: ${missingFields.join(', ')}.`,
    );
  }
}

export class InvalidServicePaymentReferenceError extends SispError {
  constructor(
    readonly invalidFields: readonly string[],
    readonly transactionCode: string = TransactionCode.ServicePayment,
  ) {
    super(
      `${invalidServiceReferenceRule(transactionCode)} Invalid fields: ${invalidFields.join(', ')}.`,
    );
  }
}

function invalidServiceReferenceRule(transactionCode: string): string {
  const { entityCode, referenceNumber } = SERVICE_REFERENCE_LENGTHS;

  return transactionCode === TransactionCode.PhoneRecharge
    ? `Recharges accept an entityCode of at most ${entityCode} digits and a referenceNumber of at most ${referenceNumber} digits.`
    : `Service payments require a ${entityCode}-digit entityCode and a ${referenceNumber}-digit referenceNumber.`;
}

export class TransactionStatusTransportError extends SispError {
  constructor(
    message: string,
    readonly retryable = true,
  ) {
    super(message);
  }
}

export class CorrelationRequiredError extends SispError {}

export class RetentionWindowError extends SispError {}

export class RetentionWindowRequiredError extends RetentionWindowError {
  constructor() {
    super(
      'Request metadata pruning needs a retention window. Pass olderThanDays or set security.metadataRetentionDays.',
    );
  }
}

export class RetentionWindowInvalidError extends RetentionWindowError {
  constructor(readonly days: unknown) {
    super(
      `Request metadata pruning needs olderThanDays to be a non-negative integer, received ${String(days)}. Use 0 to purge everything up to now.`,
    );
  }
}
