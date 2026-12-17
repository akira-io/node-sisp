import { describe, expect, it } from 'vitest';
import { paymentAttemptOperation } from '../../src/domain/value-objects/payment-operation';

const attempt = {
  merchant_ref: 'request-ref',
  merchant_session: 'request-session',
};
const storedRequest = {
  merchantRef: attempt.merchant_ref,
  merchantSession: attempt.merchant_session,
  transactionCode: '2',
};

describe('paymentAttemptOperation', () => {
  it('reports missing legacy details as unknown, not as an untokenized request', () => {
    expect(paymentAttemptOperation({ ...attempt, payload: null })).toBeNull();
    expect(paymentAttemptOperation({ ...attempt, payload: storedRequest })).toBeNull();
  });

  it('does not use a request from a different attempt', () => {
    expect(
      paymentAttemptOperation({
        ...attempt,
        payload: { ...storedRequest, merchantSession: 'earlier-session', token: '' },
      }),
    ).toBeNull();
  });
});
