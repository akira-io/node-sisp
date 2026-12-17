import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { requireKnex } from '../helpers/knex';
import {
  recutReceipt,
  sentPair,
  serviceCallback,
  serviceReferenceTypes,
  serviceTransaction,
  swappedPair,
} from '../helpers/service-reference';
import { createSideEffectSisp, sideEffectConfig } from '../helpers/side-effect-sisp';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSideEffectSisp(vi.fn());
});

afterEach(async () => {
  await sisp.destroy();
});

async function statusOf(id: number) {
  return (await sisp.models.transactions.findById(id))?.status;
}

describe.each(
  serviceReferenceTypes,
)('stateful reference edges for code $transactionCode', (type) => {
  it.each([
    { entityCode: sentPair.entityCode, referenceNumber: swappedPair.referenceNumber },
    { entityCode: swappedPair.entityCode, referenceNumber: sentPair.referenceNumber },
  ])('rejects an echo where only one field differs: %o', async (echo) => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);

    const outcome = await sisp.handleCallback(serviceCallback(type, echo));

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(await statusOf(transaction.id)).toBe('failed');
  });

  it('judges the stored transaction code when the callback leaves it out', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);

    const outcome = await sisp.handleCallback(
      serviceCallback(type, swappedPair, {}, ['transactionCode']),
    );

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(await statusOf(transaction.id)).toBe('failed');
  });

  it('rejects the swapped pair re-cut into the timestamp and the receipt', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);
    const genuine = serviceCallback(
      type,
      { entityCode: '10112', referenceNumber: '345' },
      recutReceipt.genuine,
    );
    const forged = serviceCallback(
      type,
      { entityCode: '101', referenceNumber: '12345' },
      recutReceipt.forged,
    );

    const outcome = await sisp.handleCallback(forged);

    expect(forged.fingerprint).toBe(genuine.fingerprint);
    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(await statusOf(transaction.id)).toBe('failed');
  });

  it('rejects a pair re-cut across the reference and entity boundary', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode, {
      entityCode: '00011',
      referenceNumber: '000002112',
    });
    const genuine = serviceCallback(type, { entityCode: '11211', referenceNumber: '000000002' });
    const forged = serviceCallback(type, { entityCode: '11', referenceNumber: '000000002112' });

    const outcome = await sisp.handleCallback(forged);

    expect(forged.fingerprint).toBe(genuine.fingerprint);
    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(await statusOf(transaction.id)).toBe('failed');
  });

  it('checks a token payment callback', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);

    const outcome = await sisp.handleCallback(
      serviceCallback({ ...type, messageType: 'B' }, swappedPair),
    );

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(await statusOf(transaction.id)).toBe('failed');
  });

  it('leaves a callback that does not complete the payment alone', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);

    const outcome = await sisp.handleCallback(
      serviceCallback({ ...type, messageType: 'X' }, swappedPair),
    );

    expect(outcome.reason).not.toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(await statusOf(transaction.id)).toBe('pending');
  });

  it('prefers the stored column over the stored request', async () => {
    const transaction = await serviceTransaction(sisp, type.transactionCode);
    await sisp.models.transactions.update(transaction.id, {
      payload: { transactionCode: type.transactionCode, ...swappedPair },
    });

    const outcome = await sisp.handleCallback(serviceCallback(type, sentPair));

    expect(outcome.verified).toBe(true);
    expect(await statusOf(transaction.id)).toBe('completed');
  });
});

describe('stateful recharge sent with the phone number only', () => {
  const recharge = { transactionCode: '3', messageType: 'M' };

  it('completes when the gateway echoes the operator it chose', async () => {
    const transaction = await serviceTransaction(sisp, '3', { referenceNumber: '101123450' });

    const outcome = await sisp.handleCallback(
      serviceCallback(recharge, { entityCode: '00003', referenceNumber: '101123450' }),
    );

    expect(outcome.verified).toBe(true);
    expect(await statusOf(transaction.id)).toBe('completed');
  });

  it('rejects a phone number split into an entity code', async () => {
    const transaction = await serviceTransaction(sisp, '3', { referenceNumber: '101123450' });

    const outcome = await sisp.handleCallback(
      serviceCallback(recharge, { entityCode: '10112', referenceNumber: '3450' }),
    );

    expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    expect(await statusOf(transaction.id)).toBe('failed');
  });
});

describe('stateful row without a transaction code', () => {
  it('judges the configured service code', async () => {
    const configured = await createSisp({ ...sideEffectConfig(vi.fn()), transactionCode: '2' });

    try {
      const transaction = await serviceTransaction(configured, '2');
      await requireKnex(configured)(configured.config.tables.transactions)
        .where('id', transaction.id)
        .update({ transaction_code: null });

      const outcome = await configured.handleCallback(
        serviceCallback({ transactionCode: '2', messageType: 'P' }, swappedPair),
      );

      expect(outcome.reason).toBe(CallbackRejectionReasons.ReferenceMismatch);
    } finally {
      await configured.destroy();
    }
  });
});
