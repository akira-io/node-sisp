import { describe, expect, it } from 'vitest';
import { InvalidServicePaymentReferenceError } from '../../src/domain/errors/exceptions';
import { resolvePaymentValidation } from '../../src/domain/policies/payment-validation';
import {
  acceptsServiceReference,
  SERVICE_REFERENCE_LENGTHS,
  serviceReference,
  serviceReferenceErrors,
  serviceReferenceMessage,
} from '../../src/domain/service-payment-reference';
import { validatePaymentInput } from '../../src/infrastructure/http/validate-payment-input';

const validBody = {
  amount: 1500,
  items: [{ product_name: 'Recarga', quantity: 1, unit_price: 1500, total_price: 1500 }],
};

describe('service payment reference lengths', () => {
  it('declares the protocol lengths in one place', () => {
    expect(SERVICE_REFERENCE_LENGTHS).toEqual({ entityCode: 5, referenceNumber: 9 });
  });

  it('accepts exactly the declared number of digits', () => {
    const entity = '1'.repeat(SERVICE_REFERENCE_LENGTHS.entityCode);
    const reference = '1'.repeat(SERVICE_REFERENCE_LENGTHS.referenceNumber);

    expect(serviceReference('entityCode', '2', entity)).toBe(entity);
    expect(serviceReference('entityCode', '2', `${entity}1`)).toBeNull();
    expect(serviceReference('referenceNumber', '2', reference)).toBe(reference);
    expect(serviceReference('referenceNumber', '2', `${reference}1`)).toBeNull();
    expect(serviceReference('referenceNumber', '2', '9912345')).toBeNull();
    expect(serviceReference('referenceNumber', '1', '9912345')).toBeNull();
  });

  it('words the validator and the domain error from the declared lengths', () => {
    const result = validatePaymentInput(
      {
        amount: '10',
        entityCode: '1',
        referenceNumber: '1',
        items: [{ product_name: 'Factura', quantity: 1, unit_price: '10', total_price: '10' }],
      },
      undefined,
      '2',
    );

    expect(serviceReferenceMessage('entityCode')).toBe('The entityCode must be exactly 5 digits.');
    expect(result.errors.entityCode).toEqual([serviceReferenceMessage('entityCode')]);
    expect(result.errors.referenceNumber).toEqual([serviceReferenceMessage('referenceNumber')]);
    expect(new InvalidServicePaymentReferenceError(['entityCode']).message).toBe(
      'Service payments require a 5-digit entityCode and a 9-digit referenceNumber. Invalid fields: entityCode.',
    );
  });
});

describe('recharge reference', () => {
  it('keeps up to the declared number of digits as given', () => {
    expect(serviceReference('referenceNumber', '3', '9912345')).toBe('9912345');
    expect(serviceReference('referenceNumber', '3', '991234567')).toBe('991234567');
    expect(serviceReference('referenceNumber', '3', '0991234')).toBe('0991234');
    expect(serviceReference('entityCode', '3', '00003')).toBe('00003');
    expect(serviceReference('entityCode', '3', '3')).toBe('3');
  });

  it('refuses more digits than the protocol field holds, or anything but digits', () => {
    expect(serviceReference('referenceNumber', '3', '9912345678')).toBeNull();
    expect(serviceReference('referenceNumber', '3', '+2389912345')).toBeNull();
    expect(serviceReference('referenceNumber', '3', ' 9912345')).toBeNull();
    expect(serviceReference('referenceNumber', '3', '')).toBeNull();
    expect(serviceReference('entityCode', '3', '000003')).toBeNull();
  });

  it('accepts a blank recharge field but not a blank service payment field', () => {
    expect(acceptsServiceReference('referenceNumber', '3', '')).toBe(true);
    expect(acceptsServiceReference('referenceNumber', '3', undefined)).toBe(true);
    expect(acceptsServiceReference('referenceNumber', '3', null)).toBe(true);
    expect(acceptsServiceReference('referenceNumber', '3', 9912345)).toBe(true);
    expect(acceptsServiceReference('referenceNumber', '3', '9912345678')).toBe(false);
    expect(acceptsServiceReference('referenceNumber', '2', '')).toBe(false);
  });

  it('words the recharge errors from the declared lengths', () => {
    expect(serviceReferenceErrors(['entityCode', 'referenceNumber'], '3')).toEqual({
      entityCode: ['The entityCode must be at most 5 digits.'],
      referenceNumber: ['The referenceNumber must be at most 9 digits.'],
    });
    expect(new InvalidServicePaymentReferenceError(['entityCode'], '3').message).toBe(
      'Recharges accept an entityCode of at most 5 digits and a referenceNumber of at most 9 digits. Invalid fields: entityCode.',
    );
  });

  it.each([
    ['9912345678', '00003'],
    ['+2389912345', '0003A'],
    [' 9912345', '000003'],
  ])('rejects the recharge phone number %s and entity code %s', (referenceNumber, entityCode) => {
    const result = validatePaymentInput(
      { ...validBody, entityCode, referenceNumber },
      undefined,
      '3',
    );

    expect(result.errors.referenceNumber).toEqual([
      'The referenceNumber must be at most 9 digits.',
    ]);
    expect(result.errors.entityCode ?? []).toEqual(
      entityCode === '00003' ? [] : ['The entityCode must be at most 5 digits.'],
    );
  });

  it('validates recharge fields from an allowed client transaction code', () => {
    const options = resolvePaymentValidation({ allowClientTransactionCode: true }, '132');
    const rejected = validatePaymentInput(
      { ...validBody, transactionCode: '3', referenceNumber: '9912345678' },
      options,
      '1',
    );
    const accepted = validatePaymentInput(
      { ...validBody, transactionCode: 3, entityCode: 3, referenceNumber: 9912345 },
      options,
      '1',
    );

    expect(rejected.errors.referenceNumber).toEqual([
      'The referenceNumber must be at most 9 digits.',
    ]);
    expect(accepted.valid).toBe(true);
  });
});
