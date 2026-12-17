import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { UnableToGenerateUniquePaymentIdentifiersError } from '../../src/domain/errors/exceptions';
import { generateCallbackFingerprint } from '../../src/infrastructure/fingerprints/callback-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import { requireKnex } from '../helpers/knex';
import {
  baseConfig,
  createFailedTransaction,
  paymentRequest,
  retryFailedTransaction,
  retryRequest,
} from '../helpers/transaction-attempts';

let sisp: Sisp | null = null;

afterEach(async () => {
  await sisp?.destroy();
  sisp = null;
});

describe('transaction attempts', () => {
  it('fails explicitly without persisting a duplicate when custom generators collide', async () => {
    sisp = await createSisp({
      ...baseConfig(),
      generators: {
        merchantReference: () => 'R-fixed',
        merchantSession: () => 'S-fixed',
        timeStamp: () => '2026-06-12 10:00:00',
      },
      identifierGeneration: { maxAttempts: 2, collisionRetrySleepMs: 0 },
    });

    const first = await sisp.handlers.handlePayment(paymentRequest());

    expect(first.type).toBe('html');

    await expect(sisp.handlers.handlePayment(paymentRequest())).rejects.toThrow(
      UnableToGenerateUniquePaymentIdentifiersError,
    );

    const transactions = await requireKnex(sisp)(sisp.config.tables.transactions);
    const attempts = await requireKnex(sisp)(sisp.config.tables.transactionAttempts);

    expect(transactions).toHaveLength(1);
    expect(attempts).toHaveLength(1);
  });

  it('keeps the merchant reference and rotates only the merchant session on retry', async () => {
    sisp = await createSisp(baseConfig());

    const retried = await retryFailedTransaction(sisp);
    const attempts = await sisp.models.transactionAttempts.listByTransaction(retried.id);

    expect(retried.status).toBe('pending');
    expect(retried.merchant_ref).toBe('R20260612100000');
    expect(retried.merchant_session).not.toBe('S20260612100000');
    expect(attempts).toHaveLength(2);
    expect(attempts[0]?.merchant_ref).toBe('R20260612100000');
    expect(attempts[0]?.merchant_session).toBe('S20260612100000');
    expect(attempts[0]?.superseded_at).not.toBeNull();
    expect(attempts[1]?.merchant_ref).toBe('R20260612100000');
    expect(attempts[1]?.merchant_session).toBe(retried.merchant_session);
    expect(attempts[1]?.superseded_at).toBeNull();
  });

  it('rejects retry attempts after the configured cap is reached', async () => {
    sisp = await createSisp({ ...baseConfig(), retry: { maxAttempts: 1 } });

    const transaction = await createFailedTransaction(sisp);

    await expect(
      sisp.handlers.handleRetryPayment(retryRequest(sisp.signedRetryUrl(transaction.id))),
    ).resolves.toEqual({
      type: 'json',
      status: 409,
      data: { message: 'Payment retry limit exceeded after 1 attempts.' },
    });
  });

  it('continues retry when legacy attempt backfill collides with another request', async () => {
    sisp = await createSisp(baseConfig());

    const transaction = await sisp.models.transactions.create({
      merchantRef: 'R20260612111111',
      merchantSession: 'S20260612111111',
      amount: 1500,
    });
    const failed = await sisp.models.transactions.update(transaction.id, {
      status: 'failed',
      transaction_id: 'TID-legacy',
      message_type: '6',
      response_code: '01',
      merchant_response: '00',
      fingerprint: 'fp',
    });
    const createFromTransaction = sisp.models.transactionAttempts.createFromTransaction.bind(
      sisp.models.transactionAttempts,
    );
    let raceInserted = false;

    vi.spyOn(sisp.models.transactionAttempts, 'createFromTransaction').mockImplementation(
      async (record) => {
        if (!raceInserted) {
          raceInserted = true;
          await createFromTransaction(record);
          throw Object.assign(
            new Error(
              'UNIQUE constraint failed: sisp_transaction_attempts.transaction_id, sisp_transaction_attempts.attempt_number',
            ),
            { code: 'SQLITE_CONSTRAINT' },
          );
        }

        return createFromTransaction(record);
      },
    );

    const response = await sisp.handlers.handleRetryPayment(
      retryRequest(sisp.signedRetryUrl(failed.id)),
    );
    const attempts = await sisp.models.transactionAttempts.listByTransaction(failed.id);
    const retried = await sisp.models.transactions.findById(failed.id);

    expect(response.type).toBe('html');
    expect(attempts).toHaveLength(2);
    expect(attempts[0]?.attempt_number).toBe(1);
    expect(attempts[1]?.attempt_number).toBe(2);
    expect(retried?.status).toBe('pending');
  });

  it('honors the retry attempt cap when generated sessions keep colliding', async () => {
    sisp = await createSisp({
      ...baseConfig(),
      generators: {
        merchantSession: () => 'S20260612100000',
      },
      identifierGeneration: { maxAttempts: 2, collisionRetrySleepMs: 0 },
    });

    const failed = await createFailedTransaction(sisp);

    await expect(
      sisp.handlers.handleRetryPayment(retryRequest(sisp.signedRetryUrl(failed.id))),
    ).rejects.toThrow(UnableToGenerateUniquePaymentIdentifiersError);

    const attempts = await sisp.models.transactionAttempts.listByTransaction(failed.id);
    const stored = await sisp.models.transactions.findById(failed.id);

    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.superseded_at).toBeNull();
    expect(stored?.status).toBe('failed');
  });

  it('does not let a late failed callback from an old attempt overwrite the active retry', async () => {
    sisp = await createSisp(baseConfig());

    const retried = await retryFailedTransaction(sisp);
    const [oldAttempt] = await sisp.models.transactionAttempts.listByTransaction(retried.id);

    if (oldAttempt === undefined) {
      throw new Error('Old attempt was not found.');
    }

    await sisp.handleCallback(
      sisp.generateSandboxPayload(
        {
          amount: 1500,
          merchantRef: oldAttempt.merchant_ref,
          merchantSession: oldAttempt.merchant_session,
        },
        'failed',
      ),
    );

    const updated = await sisp.models.transactions.findById(retried.id);
    const attempts = await sisp.models.transactionAttempts.listByTransaction(retried.id);

    expect(updated?.status).toBe('pending');
    expect(updated?.merchant_session).toBe(retried.merchant_session);
    expect(attempts[0]?.status).toBe('failed');
    expect(attempts[1]?.status).toBe('pending');
  });

  it.each([
    '',
    'Original receipt',
  ])('uses only the effective attempt receipt when a late callback wins (%j)', async (olderReceipt) => {
    sisp = await createSisp({ ...baseConfig(), transactionCode: '2' });
    const retried = await retryFailedTransaction(sisp, '2');
    const [oldAttempt] = await sisp.models.transactionAttempts.listByTransaction(retried.id);
    if (!oldAttempt) throw new Error('Old attempt was not found.');
    await sisp.models.transactions.update(retried.id, { payload: { existing: 'kept' } });

    const signedServiceCallback = (merchantSession: string, clientReceipt: string, id: string) => {
      if (!sisp) throw new Error('SISP test instance has not been created.');
      const source = sisp.generateSandboxPayload({
        amount: 1500,
        merchantRef: retried.merchant_ref,
        merchantSession,
        entityCode: retried.entity_code,
        referenceNumber: retried.reference_number,
      });
      const payload = { ...source, messageType: 'P', clientReceipt, transactionID: id };
      return {
        ...payload,
        fingerprint: generateCallbackFingerprint(computeToken('TEST_POS_AUT_CODE'), payload),
      };
    };

    expect(
      (
        await sisp.handleCallback(
          signedServiceCallback(retried.merchant_session, 'Retry receipt', 'RETRY'),
        )
      ).verified,
    ).toBe(true);
    expect((await sisp.models.transactions.findById(retried.id))?.payload).toEqual({
      existing: 'kept',
      client_receipt: 'Retry receipt',
    });
    expect(
      (
        await sisp.handleCallback(
          signedServiceCallback(oldAttempt.merchant_session, olderReceipt, 'ORIGINAL'),
        )
      ).verified,
    ).toBe(true);

    const saved = await sisp.models.transactions.findById(retried.id);
    expect(saved?.merchant_session).toBe(oldAttempt.merchant_session);
    expect(saved?.transaction_id).toBe('ORIGINAL');
    expect(saved?.payload).toEqual({
      existing: 'kept',
      ...(olderReceipt ? { client_receipt: olderReceipt } : {}),
    });
  });

  it('promotes a late successful callback from an old attempt', async () => {
    sisp = await createSisp(baseConfig());

    const retried = await retryFailedTransaction(sisp);
    const [oldAttempt] = await sisp.models.transactionAttempts.listByTransaction(retried.id);

    if (oldAttempt === undefined) {
      throw new Error('Old attempt was not found.');
    }

    await sisp.handleCallback(
      sisp.generateSandboxPayload({
        amount: 1500,
        merchantRef: oldAttempt.merchant_ref,
        merchantSession: oldAttempt.merchant_session,
      }),
    );

    const updated = await sisp.models.transactions.findById(retried.id);
    const attempts = await sisp.models.transactionAttempts.listByTransaction(retried.id);

    expect(updated?.status).toBe('completed');
    expect(updated?.merchant_session).toBe(oldAttempt.merchant_session);
    expect(attempts[0]?.status).toBe('completed');
    expect(attempts[1]?.status).toBe('pending');
  });
});
