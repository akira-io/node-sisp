import { describe, expect, it } from 'vitest';
import { createStatelessSisp } from '../../src/application/create-stateless-sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import {
  merchantRef,
  merchantSession,
  recutReceipt,
  sentPair,
  serviceCallback,
  serviceReferenceTypes,
  swappedPair,
} from '../helpers/service-reference';
import { signedErrorCallback } from '../pipelines/callback-pipeline-harness';
import { InMemoryPaymentCorrelationStore } from './in-memory-correlation-store';

function makeSisp(correlation?: InMemoryPaymentCorrelationStore) {
  return createStatelessSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    baseUrl: 'https://shop.test',
    appKey: 'app-key',
    ...(correlation ? { correlation } : {}),
  });
}

describe.each(
  serviceReferenceTypes,
)('stateless callback for transaction code $transactionCode', (type) => {
  const expected = { amount: 1500, transactionCode: type.transactionCode, ...sentPair };

  it('rejects a callback that pays the swapped pair', async () => {
    const outcome = await makeSisp().handleCallback(serviceCallback(type, swappedPair), expected);

    expect(outcome.verified).toBe(false);
    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
  });

  it('accepts the echoed pair when it differs only by leading zeros', async () => {
    const outcome = await makeSisp().handleCallback(
      serviceCallback(type, { entityCode: '101', referenceNumber: '12345' }),
      expected,
    );

    expect(outcome.verified).toBe(true);
  });

  it('rejects a success callback that leaves the echoed pair out', async () => {
    const outcome = await makeSisp().handleCallback(serviceCallback(type, {}), expected);

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
  });

  it('compares only the fields the expected payment gives', async () => {
    const outcome = await makeSisp().handleCallback(serviceCallback(type, swappedPair), {
      amount: 1500,
      referenceNumber: sentPair.referenceNumber,
    });

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
  });

  it('accepts the swapped pair when the expected payment gives no reference, as before', async () => {
    const outcome = await makeSisp().handleCallback(serviceCallback(type, swappedPair), {
      amount: 1500,
    });

    expect(outcome.verified).toBe(true);
  });

  it('rejects the swapped pair against the correlation record', async () => {
    const correlation = new InMemoryPaymentCorrelationStore();
    const sisp = makeSisp(correlation);
    await correlation.record(
      sisp.buildRequestPayload({
        amount: 1500,
        merchantRef,
        merchantSession,
        transactionCode: type.transactionCode,
        ...sentPair,
      }),
    );

    const outcome = await sisp.handleCallback(serviceCallback(type, swappedPair));

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(correlation.processed[0]?.outcome.reason).toBe(
      CallbackRejectionReasons.ReferenceMismatch,
    );
  });

  it('rejects a pair re-cut across the reference and entity boundary', async () => {
    const outcome = await makeSisp().handleCallback(
      serviceCallback(type, { entityCode: '11', referenceNumber: '000000002112' }),
      { amount: 1500, entityCode: '00011', referenceNumber: '000002112' },
    );

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
  });

  it('verifies a sandbox callback, which echoes the pair it was sent', async () => {
    const sisp = makeSisp();
    const payload = sisp.generateSandboxPayload(
      { merchantRef, merchantSession, ...expected },
      'service-payment',
    );

    expect(payload.entityCode).toBe(sentPair.entityCode);
    expect(payload.reference).toBe(sentPair.referenceNumber);
    expect((await sisp.handleCallback(payload, expected)).verified).toBe(true);
  });

  it('leaves an error callback to the gateway answer', async () => {
    const outcome = await makeSisp().handleCallback(signedErrorCallback(), expected);

    expect(outcome.verified).toBe(true);
    expect(outcome.status).toBe('failed');
  });

  it('rejects the swapped pair re-cut into the timestamp and the receipt', async () => {
    const outcome = await makeSisp().handleCallback(
      serviceCallback(type, { entityCode: '101', referenceNumber: '12345' }, recutReceipt.forged),
      expected,
    );

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
  });

  it('rejects an echo where only the entity code differs', async () => {
    const outcome = await makeSisp().handleCallback(
      serviceCallback(type, { ...sentPair, entityCode: swappedPair.entityCode }),
      expected,
    );

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
  });

  it('does not compare a field the expected payment gives as null or blank', async () => {
    const outcome = await makeSisp().handleCallback(serviceCallback(type, swappedPair), {
      amount: 1500,
      entityCode: null,
      referenceNumber: '',
    });

    expect(outcome.verified).toBe(true);
  });
});

describe('stateless purchase recorded with blank references', () => {
  it('accepts whatever the callback echoes', async () => {
    const correlation = new InMemoryPaymentCorrelationStore();
    const sisp = makeSisp(correlation);
    await correlation.record(
      sisp.buildRequestPayload({ amount: 1500, merchantRef, merchantSession }),
    );

    const outcome = await sisp.handleCallback(
      serviceCallback({ transactionCode: '1', messageType: '8' }, swappedPair),
    );

    expect(outcome.verified).toBe(true);
  });
});
