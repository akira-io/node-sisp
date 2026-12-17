import { describe, expect, it } from 'vitest';
import { TransactionCode } from '../../src/domain/enums/transaction-code';
import {
  PaymentOperationKind,
  paymentAttemptOperation,
  resolvePaymentOperation,
  transactionPaymentOperation,
} from '../../src/domain/value-objects/payment-operation';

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

describe('resolvePaymentOperation', () => {
  it.each([
    [TransactionCode.Purchase, false, PaymentOperationKind.Purchase],
    [TransactionCode.ServicePayment, false, PaymentOperationKind.ServicePayment],
    [TransactionCode.PhoneRecharge, false, PaymentOperationKind.PhoneRecharge],
    [TransactionCode.TokenPurchase, true, PaymentOperationKind.TokenPurchase],
    [TransactionCode.ServicePayment, true, PaymentOperationKind.TokenServicePayment],
    [TransactionCode.PhoneRecharge, true, PaymentOperationKind.TokenRecharge],
  ])('resolves code %s with token %s', (transactionCode, tokenPresent, kind) => {
    expect(resolvePaymentOperation(transactionCode, tokenPresent)).toBe(kind);
  });

  it('splits the two code-2 operations by token presence alone', () => {
    const card = resolvePaymentOperation(TransactionCode.ServicePayment, false);
    const token = resolvePaymentOperation(TransactionCode.ServicePayment, true);

    expect(card).toBe(PaymentOperationKind.ServicePayment);
    expect(token).toBe(PaymentOperationKind.TokenServicePayment);
    expect(card).not.toBe(token);
  });

  it('reads a token left only on the stored request when the flag is unset', () => {
    expect(
      transactionPaymentOperation({
        transaction_code: TransactionCode.ServicePayment,
        tokenized: false,
        payload: { token: 'legacy-token' },
      }),
    ).toEqual({
      transactionCode: TransactionCode.ServicePayment,
      tokenized: true,
      kind: PaymentOperationKind.TokenServicePayment,
    });
  });

  it('trusts the tokenized flag over an empty token in the request payload', () => {
    expect(
      transactionPaymentOperation({
        transaction_code: TransactionCode.ServicePayment,
        tokenized: true,
        payload: { token: '' },
      }),
    ).toEqual({
      transactionCode: TransactionCode.ServicePayment,
      tokenized: true,
      kind: PaymentOperationKind.TokenServicePayment,
    });
  });

  it.each([
    null,
    '',
  ])('reports a transaction without a stored code (%j) as unknown', (transactionCode) => {
    expect(
      transactionPaymentOperation({
        transaction_code: transactionCode,
        tokenized: true,
        payload: { token: 'card-token' },
      }),
    ).toBeNull();
  });

  it('does not invent an operation for a code that needs the other token state', () => {
    expect(resolvePaymentOperation(TransactionCode.TokenPurchase, false)).toBeNull();
    expect(resolvePaymentOperation(TransactionCode.Purchase, true)).toBeNull();
    expect(resolvePaymentOperation(TransactionCode.EnrollmentRequest, true)).toBeNull();
    expect(resolvePaymentOperation(TransactionCode.TokenCancel, false)).toBeNull();
  });
});
