import { afterEach, describe, expect, it } from 'vitest';
import { InvalidTokenEnrollmentError } from '../../src';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';

let sisp: Sisp | undefined;

async function sispGenerating(merchantRef: string, merchantSession: string): Promise<Sisp> {
  sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'token-identifier-width-app-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    generators: {
      merchantReference: () => merchantRef,
      merchantSession: () => merchantSession,
      timeStamp: () => '2026-12-17 10:00:00',
    },
  });

  return sisp;
}

afterEach(async () => {
  await sisp?.destroy();
  sisp = undefined;
});

describe('token enrollment identifier width', () => {
  it.each([
    ['1', '23', ['merchantRef', 'merchantSession']],
    ['12', '3', ['merchantRef', 'merchantSession']],
    ['R12345678901234', '3', ['merchantSession']],
    ['1', 'S12345678901234', ['merchantRef']],
    ['R123456789012345', 'S12345678901234', ['merchantRef']],
    [' R1234567890123', 'S12345678901234', ['merchantRef']],
  ])('refuses the pair (%s, %s) from custom generators without storing it', async (merchantRef, merchantSession, invalidFields) => {
    const instance = await sispGenerating(merchantRef, merchantSession);

    const enrolling = instance.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: 1 });

    await expect(enrolling).rejects.toBeInstanceOf(InvalidTokenEnrollmentError);
    await expect(enrolling).rejects.toMatchObject({ invalidFields });
    expect(await instance.storage.tokens.listByOwner('90051', 'customer-42')).toEqual([]);
  });

  it('signs and stores a pair of 15 characters each', async () => {
    const instance = await sispGenerating('R12345678901234', 'S12345678901234');

    const request = await instance.tokens.enroll({
      ownerReference: 'customer-42',
      minimumAmount: 1,
    });

    expect(request).toMatchObject({
      merchantRef: 'R12345678901234',
      merchantSession: 'S12345678901234',
    });
    expect(
      await instance.storage.tokens.findByEnrollmentRequest('R12345678901234', 'S12345678901234'),
    ).toMatchObject({ owner_reference: 'customer-42' });
  });
});
