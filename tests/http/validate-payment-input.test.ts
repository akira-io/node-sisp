import { describe, expect, it } from 'vitest';
import { resolvePaymentValidation } from '../../src/domain/policies/payment-validation';
import { formatAmountEcv } from '../../src/infrastructure/http/payment-response';
import {
  DEFAULT_MAX_PAYMENT_AMOUNT,
  validatePaymentInput,
} from '../../src/infrastructure/http/validate-payment-input';

const validBody = {
  amount: 1500,
  items: [{ product_name: 'Plano Pro', quantity: 2, unit_price: 750, total_price: 1500 }],
};

describe('validatePaymentInput', () => {
  it('accepts a consistent payment body', () => {
    expect(validatePaymentInput(validBody).valid).toBe(true);
  });

  it('requires amount and items', () => {
    const result = validatePaymentInput({});

    expect(result.valid).toBe(false);
    expect(result.errors.amount).toEqual(['The amount field is required.']);
    expect(result.errors.items).toEqual(['The items field is required.']);
  });

  it('requires a positive amount', () => {
    expect(validatePaymentInput({ ...validBody, amount: 0 }).errors.amount).toEqual([
      'The amount must be at least 0.01.',
    ]);
  });

  it.each(['1e12', ' 10 ', '8.001', 'abc'])('requires strict decimal amount %s', (amount) => {
    expect(validatePaymentInput({ ...validBody, amount }).errors.amount).toEqual([
      'The amount must be a decimal number.',
    ]);
  });

  it('enforces a configurable maximum amount', () => {
    const result = validatePaymentInput(
      {
        amount: 1001,
        items: [{ product_name: 'Plano Pro', quantity: 1, unit_price: 1001, total_price: 1001 }],
      },
      resolvePaymentValidation({ maxAmount: 1000 }, '132'),
    );

    expect(result.errors.amount).toEqual(['The amount may not be greater than 1000.']);
  });

  it('uses a safe default maximum amount', () => {
    expect(DEFAULT_MAX_PAYMENT_AMOUNT).toBe(10_000_000);
  });

  it('rejects line totals that do not match quantity times unit price', () => {
    const result = validatePaymentInput({
      amount: 1500,
      items: [{ product_name: 'Plano Pro', quantity: 2, unit_price: 750, total_price: 1400 }],
    });

    expect(result.errors['items.0.total_price']).toEqual([
      'Item total must equal quantity multiplied by unit price.',
    ]);
  });

  it('rejects amounts that do not match the sum of item totals', () => {
    const result = validatePaymentInput({
      amount: 2000,
      items: [{ product_name: 'Plano Pro', quantity: 2, unit_price: 750, total_price: 1500 }],
    });

    expect(result.errors.amount).toEqual(['Payment amount must equal the sum of item totals.']);
  });

  it('compares totals in minor units to avoid float drift', () => {
    const result = validatePaymentInput({
      amount: 0.3,
      items: [
        { product_name: 'A', quantity: 1, unit_price: 0.1, total_price: 0.1 },
        { product_name: 'B', quantity: 1, unit_price: 0.2, total_price: 0.2 },
      ],
    });

    expect(result.valid).toBe(true);
  });

  it('allows only configured currencies when supplied', () => {
    const result = validatePaymentInput({ ...validBody, currency: '978' });

    expect(result.errors.currency).toEqual(['The currency is not allowed.']);
    expect(
      validatePaymentInput(
        { ...validBody, currency: '978' },
        resolvePaymentValidation({ allowedCurrencies: ['132', '978'] }, '132'),
      ).valid,
    ).toBe(true);
  });

  it.each([
    'merchantRef',
    'merchantSession',
    'timeStamp',
    'transactionCode',
  ])('rejects public %s overrides', (field) => {
    const result = validatePaymentInput({ ...validBody, [field]: 'client-value' });

    expect(result.errors[field]).toEqual([
      `The ${field} field cannot be supplied by payment requests.`,
    ]);
  });

  it('can opt in to server-controlled request field overrides', () => {
    const result = validatePaymentInput(
      {
        ...validBody,
        merchantRef: 'R1',
        merchantSession: 'S1',
        timeStamp: '2026-06-12 10:00:00',
        transactionCode: '4',
      },
      resolvePaymentValidation(
        {
          allowClientMerchantIdentifiers: true,
          allowClientTimestamp: true,
          allowClientTransactionCode: true,
        },
        '132',
      ),
    );

    expect(result.valid).toBe(true);
  });

  it.each(['5', '7'])('rejects unsupported token lifecycle operation %s', (code) => {
    const opts = resolvePaymentValidation({ allowClientTransactionCode: true }, '132');
    const message = ['Token enrollment and cancellation are not supported by payment requests.'];
    expect(validatePaymentInput(validBody, opts, code).errors.transactionCode).toEqual(message);
    expect(
      validatePaymentInput({ ...validBody, transactionCode: Number(code) }, opts).errors
        .transactionCode,
    ).toEqual(message);
  });

  it('rejects half-cent item values before total comparison', () => {
    const result = validatePaymentInput({
      amount: '1.00',
      items: [{ product_name: 'A', quantity: 1, unit_price: '1.005', total_price: '1.005' }],
    });

    expect(result.errors['items.0.unit_price']).toEqual([
      'The unit price must be a number between 0 and 10000000.',
    ]);
    expect(result.errors['items.0.total_price']).toEqual([
      'The total price must be a number between 0 and 10000000.',
    ]);
  });

  it.each([
    ['kid@akira.cv', true],
    ['a@b.co', true],
    ['no-at-sign', false],
    ['two@@signs.cv', false],
    ['spaces in@mail.cv', false],
    ['@missing-local.cv', false],
    ['missing-domain@', false],
    ['no-dot@domain', false],
    ['dot-at-end@domain.', false],
    ['!@!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!.!', true],
  ] as const)('validates email %s in linear time', (email, valid) => {
    const result = validatePaymentInput({ ...validBody, customer_email: email });

    expect(result.errors.customer_email === undefined).toBe(valid);
  });

  it('rejects numeric amounts with more than two decimals and oversized item prices', () => {
    const numeric = validatePaymentInput({
      amount: 10.005,
      items: [{ product_name: 'A', quantity: 1, unit_price: 10.005, total_price: 10.005 }],
    });
    const oversized = validatePaymentInput(
      {
        amount: '10',
        items: [{ product_name: 'A', quantity: 1, unit_price: '5000', total_price: '5000' }],
      },
      resolvePaymentValidation({ maxAmount: 1000 }, '132'),
    );
    const huge = validatePaymentInput({
      amount: '10',
      items: [
        {
          product_name: 'A',
          quantity: 1,
          unit_price: '99999999999999999999',
          total_price: '99999999999999999999',
        },
      ],
    });

    expect(numeric.valid).toBe(false);
    expect(numeric.errors.amount).toBeDefined();
    expect(oversized.errors['items.0.unit_price']).toBeDefined();
    expect(huge.valid).toBe(false);
  });

  it('requires five entity digits and nine reference digits for a service payment', () => {
    const result = validatePaymentInput(validBody, undefined, '2');

    expect(result.valid).toBe(false);
    expect(result.errors.entityCode).toEqual(['The entityCode must be exactly 5 digits.']);
    expect(result.errors.referenceNumber).toEqual([
      'The referenceNumber must be exactly 9 digits.',
    ]);
  });

  it.each([
    ['1234', '123456789', 'entityCode'],
    ['123456', '123456789', 'entityCode'],
    ['12a45', '123456789', 'entityCode'],
    ['12345', '12345678', 'referenceNumber'],
    ['12345', '1234567890', 'referenceNumber'],
    ['12345678a', '123456789', 'entityCode'],
    ['12345', '12345678a', 'referenceNumber'],
    [' 12345', '123456789', 'entityCode'],
    ['123456789', '123456789', 'entityCode'],
    ['12345', '12345', 'referenceNumber'],
  ])('rejects service entity %s and reference %s on %s', (entityCode, referenceNumber, field) => {
    const result = validatePaymentInput(
      { ...validBody, entityCode, referenceNumber },
      undefined,
      '2',
    );
    const length = field === 'entityCode' ? 5 : 9;
    const other = field === 'entityCode' ? 'referenceNumber' : 'entityCode';

    expect(result.errors[field]).toEqual([`The ${field} must be exactly ${length} digits.`]);
    expect(result.errors[other]).toBeUndefined();
  });

  it('accepts a service payment whose entity and reference match the protocol', () => {
    const digits = { ...validBody, entityCode: '10010', referenceNumber: '123456789' };
    const numbers = { ...validBody, entityCode: 10010, referenceNumber: 123456789 };

    expect(validatePaymentInput(digits, undefined, '2').valid).toBe(true);
    expect(validatePaymentInput(numbers, undefined, '2').valid).toBe(true);
  });

  it('leaves entity and reference optional for every other transaction code', () => {
    expect(validatePaymentInput(validBody).valid).toBe(true);
    expect(
      validatePaymentInput({ ...validBody, entityCode: '12', referenceNumber: 'nope' }).valid,
    ).toBe(true);
    expect(validatePaymentInput(validBody, undefined, '3').valid).toBe(true);
  });

  it('validates service fields from an allowed client transaction code', () => {
    const options = resolvePaymentValidation({ allowClientTransactionCode: true }, '132');
    const rejected = validatePaymentInput({ ...validBody, transactionCode: '2' }, options, '1');
    const numeric = validatePaymentInput({ ...validBody, transactionCode: 2 }, options, '1');
    const accepted = validatePaymentInput(
      {
        ...validBody,
        transactionCode: 2,
        entityCode: '10010',
        referenceNumber: '123456789',
      },
      options,
      '1',
    );
    const purchase = validatePaymentInput({ ...validBody, transactionCode: '1' }, options, '2');
    const configured = validatePaymentInput({ ...validBody }, options, '2');
    const blank = validatePaymentInput({ ...validBody, transactionCode: '' }, options, '2');

    expect(rejected.errors.entityCode).toEqual(['The entityCode must be exactly 5 digits.']);
    expect(numeric.errors.entityCode).toEqual(['The entityCode must be exactly 5 digits.']);
    expect(accepted.valid).toBe(true);
    expect(purchase.valid).toBe(true);
    expect(configured.errors.referenceNumber).toEqual([
      'The referenceNumber must be exactly 9 digits.',
    ]);
    expect(blank.errors.entityCode).toEqual(['The entityCode must be exactly 5 digits.']);
  });

  it('validates item fields and customer email', () => {
    const result = validatePaymentInput({
      amount: 100,
      items: [{ quantity: 0, unit_price: -1 }],
      customer_email: 'not-an-email',
    });

    expect(result.errors['items.0.product_name']).toBeDefined();
    expect(result.errors['items.0.quantity']).toBeDefined();
    expect(result.errors['items.0.unit_price']).toBeDefined();
    expect(result.errors.customer_email).toBeDefined();
  });
});

describe('formatAmountEcv', () => {
  it.each([
    [1500, '1.500 ECV'],
    [1500.4, '1.500 ECV'],
    [1234567, '1.234.567 ECV'],
    [5, '5 ECV'],
  ])('formats %s as %s', (amount, expected) => {
    expect(formatAmountEcv(amount)).toBe(expected);
  });
});
