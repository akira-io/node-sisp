import { describe, expect, it } from 'vitest';
import * as api from '../src';
import {
  DuplicatePaymentIdentifierError,
  IdempotencyKeyReusedError,
  InvalidServicePaymentReferenceError,
  PaymentRetryLimitExceededError,
  SispError,
  TransactionStateError,
  TransactionStatusTransportError,
  UnableToGenerateUniquePaymentIdentifiersError,
} from '../src';

describe('public API', () => {
  it('exports public SISP error subclasses for instanceof narrowing', () => {
    const errors = [
      new DuplicatePaymentIdentifierError('duplicate'),
      new IdempotencyKeyReusedError('key'),
      new InvalidServicePaymentReferenceError(['entityCode']),
      new PaymentRetryLimitExceededError(3),
      new TransactionStateError('invalid state'),
      new TransactionStatusTransportError('gateway unavailable'),
      new UnableToGenerateUniquePaymentIdentifiersError(3),
    ];

    for (const error of errors) {
      expect(error).toBeInstanceOf(SispError);
    }
  });

  it('exports isTokenLifecycleMessageType next to the other message type predicates', () => {
    expect(api.isTokenLifecycleMessageType('A')).toBe(true);
    expect(api.isTokenLifecycleMessageType('8')).toBe(false);
  });

  it('keeps PayloadCipher out of the package root API', () => {
    expect('PayloadCipher' in api).toBe(false);
  });
});
