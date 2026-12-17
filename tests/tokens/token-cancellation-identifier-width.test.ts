import { afterEach, describe, expect, it } from 'vitest';
import { InvalidTokenCancellationError } from '../../src';
import type { Sisp } from '../../src/application/sisp';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { activeToken } from '../helpers/token-cancellation-callback';
import { createTokenSisp } from '../helpers/token-enrollment-callback';

let sisp: Sisp | undefined;
let generatedPair = { merchantRef: 'R00000000000001', merchantSession: 'S00000000000001' };

async function sispGeneratingCurrentPair(): Promise<Sisp> {
  sisp = await createTokenSisp({
    generators: {
      merchantReference: () => generatedPair.merchantRef,
      merchantSession: () => generatedPair.merchantSession,
      timeStamp: () => '2026-12-17 11:00:00',
    },
  });

  return sisp;
}

afterEach(async () => {
  generatedPair = { merchantRef: 'R00000000000001', merchantSession: 'S00000000000001' };
  await sisp?.destroy();
  sisp = undefined;
});

describe('token cancellation identifier width', () => {
  it.each([
    ['1', '23', ['merchantRef', 'merchantSession']],
    ['12', '3', ['merchantRef', 'merchantSession']],
    ['R12345678901234', '3', ['merchantSession']],
    ['1', 'S12345678901234', ['merchantRef']],
    ['R123456789012345', 'S12345678901234', ['merchantRef']],
    [' R1234567890123', 'S12345678901234', ['merchantRef']],
  ])('refuses the pair (%s, %s) from custom generators and leaves the token active', async (merchantRef, merchantSession, invalidFields) => {
    const instance = await sispGeneratingCurrentPair();
    const id = await activeToken(instance, 'customer-42');
    generatedPair = { merchantRef, merchantSession };

    const cancelling = instance.tokens.cancel(id, 'customer-42');

    await expect(cancelling).rejects.toBeInstanceOf(InvalidTokenCancellationError);
    await expect(cancelling).rejects.toMatchObject({ invalidFields });
    expect(await instance.storage.tokens.findById(id)).toMatchObject({
      status: TokenStatus.Active,
      cancellation_merchant_ref: null,
      cancellation_merchant_session: null,
    });
  });

  it('signs and stores a cancellation pair of 15 characters each', async () => {
    const instance = await sispGeneratingCurrentPair();
    const id = await activeToken(instance, 'customer-42');
    generatedPair = { merchantRef: 'R12345678901234', merchantSession: 'S12345678901234' };

    const request = await instance.tokens.cancel(id, 'customer-42');

    expect(request).toMatchObject({
      merchantRef: 'R12345678901234',
      merchantSession: 'S12345678901234',
    });
    expect(await instance.storage.tokens.findById(id)).toMatchObject({
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: 'R12345678901234',
      cancellation_merchant_session: 'S12345678901234',
    });
  });
});
