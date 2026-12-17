import { afterEach, describe, expect, it } from 'vitest';
import { UnableToGenerateUniquePaymentIdentifiersError } from '../../src';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { TokenStatus } from '../../src/domain/enums/token-status';

let sisp: Sisp | undefined;

function sequence(values: string[]): () => string {
  let index = 0;

  return () => values[Math.min(index++, values.length - 1)] as string;
}

async function sispGenerating(references: string[], sessions: string[]): Promise<Sisp> {
  sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'token-collision-app-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    identifierGeneration: { maxAttempts: 3, collisionRetrySleepMs: 0 },
    generators: {
      merchantReference: sequence(references),
      merchantSession: sequence(sessions),
      timeStamp: () => '2026-12-17 10:00:00',
    },
  });

  return sisp;
}

async function sispWithCancellationPair(references: string[], sessions: string[]): Promise<Sisp> {
  const instance = await sispGenerating(references, sessions);

  await instance.storage.tokens.create({
    pos_id: '90051',
    owner_reference: 'customer-1',
    minimum_amount_cents: 100,
    status: TokenStatus.Cancelling,
    enrollment_merchant_ref: 'RENROLLED000001',
    enrollment_merchant_session: 'SENROLLED000001',
    cancellation_merchant_ref: 'RCANCELPAIR0001',
    cancellation_merchant_session: 'SCANCELPAIR0001',
  });

  return instance;
}

afterEach(async () => {
  await sisp?.destroy();
  sisp = undefined;
});

describe('token enrollment identifier collisions', () => {
  it('generates new identifiers and signs again when the pair is already taken', async () => {
    const instance = await sispGenerating(
      ['RTAKEN000000001', 'RTAKEN000000001', 'RFRESH000000001'],
      ['STAKEN000000001', 'STAKEN000000001', 'SFRESH000000001'],
    );
    await instance.tokens.enroll({ ownerReference: 'customer-1', minimumAmount: 1 });

    const request = await instance.tokens.enroll({
      ownerReference: 'customer-2',
      minimumAmount: 1,
    });
    const [row] = await instance.storage.tokens.listByOwner('90051', 'customer-2');

    expect(request.merchantRef).toBe('RFRESH000000001');
    expect(request.merchantSession).toBe('SFRESH000000001');
    expect(row).toMatchObject({
      enrollment_merchant_ref: 'RFRESH000000001',
      enrollment_merchant_session: 'SFRESH000000001',
    });
    expect(
      await instance.storage.tokens.findByEnrollmentRequest('RFRESH000000001', 'SFRESH000000001'),
    ).toMatchObject({ owner_reference: 'customer-2' });
  });

  it('signs again when the pair is the cancellation pair of another row', async () => {
    const instance = await sispWithCancellationPair(
      ['RCANCELPAIR0001', 'RFRESH000000001'],
      ['SCANCELPAIR0001', 'SFRESH000000001'],
    );

    const request = await instance.tokens.enroll({
      ownerReference: 'customer-2',
      minimumAmount: 1,
    });

    expect(request).toMatchObject({
      merchantRef: 'RFRESH000000001',
      merchantSession: 'SFRESH000000001',
    });
    expect(
      await instance.storage.tokens.findByEnrollmentRequest('RFRESH000000001', 'SFRESH000000001'),
    ).toMatchObject({ owner_reference: 'customer-2' });
  });

  it('gives up when every pair is a cancellation pair', async () => {
    const instance = await sispWithCancellationPair(['RCANCELPAIR0001'], ['SCANCELPAIR0001']);

    await expect(
      instance.tokens.enroll({ ownerReference: 'customer-2', minimumAmount: 1 }),
    ).rejects.toBeInstanceOf(UnableToGenerateUniquePaymentIdentifiersError);
    expect(await instance.storage.tokens.listByOwner('90051', 'customer-2')).toEqual([]);
  });

  it('gives up after the configured number of attempts', async () => {
    const instance = await sispGenerating(['RTAKEN000000001'], ['STAKEN000000001']);
    await instance.tokens.enroll({ ownerReference: 'customer-1', minimumAmount: 1 });

    const enrolling = instance.tokens.enroll({ ownerReference: 'customer-2', minimumAmount: 1 });

    await expect(enrolling).rejects.toBeInstanceOf(UnableToGenerateUniquePaymentIdentifiersError);
    await expect(enrolling).rejects.toMatchObject({ attempts: 3 });
    expect(await instance.storage.tokens.listByOwner('90051', 'customer-2')).toEqual([]);
  });
});
