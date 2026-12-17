import { describe, expect, it } from 'vitest';
import {
  CallbackRejectionReasons,
  isCallbackRejectionReason,
} from '../../src/domain/enums/callback-rejection-reason';

describe('CallbackRejectionReasons', () => {
  it('keeps the wire values already used by the callback pipeline', () => {
    expect(CallbackRejectionReasons.InvalidFingerprint).toBe('invalid_callback_fingerprint');
    expect(CallbackRejectionReasons.DetailsMismatch).toBe('callback_details_mismatch');
    expect(CallbackRejectionReasons.UserCancelled).toBe('user_cancelled');
  });

  it('adds the service reference reason', () => {
    expect(CallbackRejectionReasons.ReferenceMismatch).toBe('callback_reference_mismatch');
    expect(isCallbackRejectionReason('callback_reference_mismatch')).toBe(true);
  });

  it('adds the stateless reasons', () => {
    expect(CallbackRejectionReasons.Replayed).toBe('callback_replayed');
    expect(CallbackRejectionReasons.UnknownTransaction).toBe('unknown_transaction');
    expect(CallbackRejectionReasons.ExpectedPaymentMissing).toBe('expected_payment_missing');
  });

  it('adds the token callback reasons', () => {
    expect(CallbackRejectionReasons.UnknownTokenRequest).toBe('unknown_token_request');
    expect(CallbackRejectionReasons.TokenAlreadyEnrolled).toBe('token_already_enrolled');
    expect(CallbackRejectionReasons.UnsupportedTokenCallback).toBe('unsupported_token_callback');
    expect(CallbackRejectionReasons.MalformedTokenCallback).toBe('malformed_token_callback');
    expect(CallbackRejectionReasons.UnexpectedMerchantResponse).toBe(
      'unexpected_merchant_response',
    );
  });

  it('narrows arbitrary strings', () => {
    expect(isCallbackRejectionReason('callback_replayed')).toBe(true);
    expect(isCallbackRejectionReason('something_else')).toBe(false);
  });
});
