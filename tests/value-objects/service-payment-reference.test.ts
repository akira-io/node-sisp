import { describe, expect, it } from 'vitest';
import { InvalidServicePaymentReferenceError } from '../../src/domain/errors/exceptions';
import {
  SERVICE_REFERENCE_LENGTHS,
  serviceEntityCode,
  serviceReferenceMessage,
  serviceReferenceNumber,
} from '../../src/domain/service-payment-reference';
import { validatePaymentInput } from '../../src/infrastructure/http/validate-payment-input';

describe('service payment reference lengths', () => {
  it('declares the protocol lengths in one place', () => {
    expect(SERVICE_REFERENCE_LENGTHS).toEqual({ entityCode: 5, referenceNumber: 9 });
  });

  it('accepts exactly the declared number of digits', () => {
    const entity = '1'.repeat(SERVICE_REFERENCE_LENGTHS.entityCode);
    const reference = '1'.repeat(SERVICE_REFERENCE_LENGTHS.referenceNumber);

    expect(serviceEntityCode(entity)).toBe(entity);
    expect(serviceEntityCode(`${entity}1`)).toBeNull();
    expect(serviceReferenceNumber(reference)).toBe(reference);
    expect(serviceReferenceNumber(`${reference}1`)).toBeNull();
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
