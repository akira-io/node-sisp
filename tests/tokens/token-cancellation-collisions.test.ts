import { afterEach, describe, expect, it } from 'vitest';
import { UnableToGenerateUniquePaymentIdentifiersError } from '../../src';
import type { Sisp } from '../../src/application/sisp';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { activeToken } from '../helpers/token-cancellation-callback';
import { createTokenSisp } from '../helpers/token-enrollment-callback';

let sisp: Sisp | undefined;
const queuedReferences: string[] = [];
const queuedSessions: string[] = [];
let generated = 0;

function next(queue: string[], prefix: string): string {
  return queue.shift() ?? `${prefix}${String(++generated).padStart(10, '0')}`;
}

async function sispWithQueuedIdentifiers(): Promise<Sisp> {
  sisp = await createTokenSisp({
    identifierGeneration: { maxAttempts: 3, collisionRetrySleepMs: 0 },
    generators: {
      merchantReference: () => next(queuedReferences, 'R'),
      merchantSession: () => next(queuedSessions, 'S'),
      timeStamp: () => '2026-12-17 11:00:00',
    },
  });

  return sisp;
}

afterEach(async () => {
  queuedReferences.length = 0;
  queuedSessions.length = 0;
  await sisp?.destroy();
  sisp = undefined;
});

describe('token cancellation identifier collisions', () => {
  it('signs again with new identifiers when the cancellation pair is taken', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const first = await activeToken(instance, 'customer-1', '111111111');
    const second = await activeToken(instance, 'customer-2', '222222222');
    queuedReferences.push('RTAKEN', 'RTAKEN', 'RFRESH');
    queuedSessions.push('STAKEN', 'STAKEN', 'SFRESH');
    await instance.tokens.cancel(first, 'customer-1');

    const request = await instance.tokens.cancel(second, 'customer-2');

    expect(request).toMatchObject({ merchantRef: 'RFRESH', merchantSession: 'SFRESH' });
    expect(await instance.storage.tokens.findById(second)).toMatchObject({
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: 'RFRESH',
      cancellation_merchant_session: 'SFRESH',
    });
  });

  it('signs again when the generated pair is the enrollment pair of another row', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const first = await activeToken(instance, 'customer-1', '111111111');
    const second = await activeToken(instance, 'customer-2', '222222222');
    const enrolled = await instance.storage.tokens.findById(first);
    queuedReferences.push(enrolled?.enrollment_merchant_ref ?? '', 'RFRESH');
    queuedSessions.push(enrolled?.enrollment_merchant_session ?? '', 'SFRESH');

    const request = await instance.tokens.cancel(second, 'customer-2');

    expect(request).toMatchObject({ merchantRef: 'RFRESH', merchantSession: 'SFRESH' });
    expect(await instance.storage.tokens.findById(second)).toMatchObject({
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: 'RFRESH',
      cancellation_merchant_session: 'SFRESH',
    });
  });

  it('gives up when every generated pair is an enrollment pair', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const id = await activeToken(instance, 'customer-1', '111111111');
    const enrolled = await instance.storage.tokens.findById(id);
    queuedReferences.push(...Array(3).fill(enrolled?.enrollment_merchant_ref ?? ''));
    queuedSessions.push(...Array(3).fill(enrolled?.enrollment_merchant_session ?? ''));

    await expect(instance.tokens.cancel(id, 'customer-1')).rejects.toBeInstanceOf(
      UnableToGenerateUniquePaymentIdentifiersError,
    );
    expect(await instance.storage.tokens.findById(id)).toMatchObject({
      status: TokenStatus.Active,
      cancellation_merchant_ref: null,
    });
  });

  it('gives up after the configured attempts and leaves the token active', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const first = await activeToken(instance, 'customer-1', '111111111');
    const second = await activeToken(instance, 'customer-2', '222222222');
    queuedReferences.push('RTAKEN', 'RTAKEN', 'RTAKEN', 'RTAKEN');
    queuedSessions.push('STAKEN', 'STAKEN', 'STAKEN', 'STAKEN');
    await instance.tokens.cancel(first, 'customer-1');

    await expect(instance.tokens.cancel(second, 'customer-2')).rejects.toBeInstanceOf(
      UnableToGenerateUniquePaymentIdentifiersError,
    );
    expect(await instance.storage.tokens.findById(second)).toMatchObject({
      status: TokenStatus.Active,
      cancellation_merchant_ref: null,
    });
  });
});
