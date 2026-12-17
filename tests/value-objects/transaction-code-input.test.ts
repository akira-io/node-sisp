import { describe, expect, it } from 'vitest';
import { resolvePaymentValidation } from '../../src/domain/policies/payment-validation';
import { normalizeTransactionCode } from '../../src/domain/transaction-code-input';
import { paymentRequestDataFrom } from '../../src/domain/value-objects/payment-request-data';
import { validatePaymentInput } from '../../src/infrastructure/http/validate-payment-input';

const servicePaymentBody = {
  amount: '10',
  items: [{ product_name: 'Factura', quantity: 1, unit_price: '10', total_price: '10' }],
};

describe('transaction code input', () => {
  it.each([
    ['2', '2'],
    [2, '2'],
    ['', null],
    [Number.POSITIVE_INFINITY, null],
    [Number.NEGATIVE_INFINITY, null],
    [Number.NaN, null],
    [null, null],
    [undefined, null],
    [true, null],
  ])('normalises %s to %s', (input, expected) => {
    expect(normalizeTransactionCode(input)).toBe(expected);
  });

  it.each([
    Number.POSITIVE_INFINITY,
    Number.NaN,
  ])('drops a non-finite code %s from the payment request data', (transactionCode) => {
    expect(paymentRequestDataFrom({ amount: 10, transactionCode }).transactionCode).toBeNull();
  });

  it.each([
    Number.POSITIVE_INFINITY,
    Number.NaN,
  ])('falls back to the configured code when the client sends %s', (transactionCode) => {
    const result = validatePaymentInput(
      { ...servicePaymentBody, transactionCode },
      resolvePaymentValidation({ allowClientTransactionCode: true }, '132'),
      '2',
    );

    expect(result.errors.entityCode).toEqual(['The entityCode must be exactly 5 digits.']);
  });
});
