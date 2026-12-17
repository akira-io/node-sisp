import { afterEach, describe, expect, it } from 'vitest';
import { UnableToGenerateUniquePaymentIdentifiersError } from '../../src';
import type { Sisp } from '../../src/application/sisp';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { activeToken } from '../helpers/token-cancellation-callback';
import {
  createTokenSisp,
  signedErrorBody,
  tokenCallbackRequest,
} from '../helpers/token-enrollment-callback';

let sisp: Sisp | undefined;
const queuedReferences: string[] = [];
const queuedSessions: string[] = [];
let generated = 0;

function next(queue: string[], prefix: string): string {
  return queue.shift() ?? `${prefix}${String(++generated).padStart(14, '0')}`;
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
    queuedReferences.push('RTAKEN000000001', 'RTAKEN000000001', 'RFRESH000000001');
    queuedSessions.push('STAKEN000000001', 'STAKEN000000001', 'SFRESH000000001');
    await instance.tokens.cancel(first, 'customer-1');

    const request = await instance.tokens.cancel(second, 'customer-2');

    expect(request).toMatchObject({
      merchantRef: 'RFRESH000000001',
      merchantSession: 'SFRESH000000001',
    });
    expect(await instance.storage.tokens.findById(second)).toMatchObject({
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: 'RFRESH000000001',
      cancellation_merchant_session: 'SFRESH000000001',
    });
  });

  it('signs again when the generated pair is the enrollment pair of another row', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const first = await activeToken(instance, 'customer-1', '111111111');
    const second = await activeToken(instance, 'customer-2', '222222222');
    const enrolled = await instance.storage.tokens.findById(first);
    queuedReferences.push(enrolled?.enrollment_merchant_ref ?? '', 'RFRESH000000001');
    queuedSessions.push(enrolled?.enrollment_merchant_session ?? '', 'SFRESH000000001');

    const request = await instance.tokens.cancel(second, 'customer-2');

    expect(request).toMatchObject({
      merchantRef: 'RFRESH000000001',
      merchantSession: 'SFRESH000000001',
    });
    expect(await instance.storage.tokens.findById(second)).toMatchObject({
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: 'RFRESH000000001',
      cancellation_merchant_session: 'SFRESH000000001',
    });
  });

  it('signs again when the pair is the enrollment of a row written without claiming it', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const id = await activeToken(instance, 'customer-1', '111111111');
    await instance.storage.tokens.create({
      pos_id: '90051',
      owner_reference: 'customer-2',
      minimum_amount_cents: 100,
      status: TokenStatus.Pending,
      enrollment_merchant_ref: 'RUNCLAIMED00001',
      enrollment_merchant_session: 'SUNCLAIMED00001',
    });
    queuedReferences.push('RUNCLAIMED00001', 'RFRESH000000001');
    queuedSessions.push('SUNCLAIMED00001', 'SFRESH000000001');

    const request = await instance.tokens.cancel(id, 'customer-1');

    expect(request).toMatchObject({
      merchantRef: 'RFRESH000000001',
      merchantSession: 'SFRESH000000001',
    });
  });

  it('signs again when the pair is the unclaimed cancellation pair of the same token', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const id = await activeToken(instance, 'customer-1', '111111111');
    await instance.storage.tokens.update(id, {
      cancellation_merchant_ref: 'ROLDRELEASE0001',
      cancellation_merchant_session: 'SOLDRELEASE0001',
    });
    queuedReferences.push('ROLDRELEASE0001', 'RFRESH000000001');
    queuedSessions.push('SOLDRELEASE0001', 'SFRESH000000001');

    const request = await instance.tokens.cancel(id, 'customer-1');

    expect(request).toMatchObject({
      merchantRef: 'RFRESH000000001',
      merchantSession: 'SFRESH000000001',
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
    queuedReferences.push(
      'RTAKEN000000001',
      'RTAKEN000000001',
      'RTAKEN000000001',
      'RTAKEN000000001',
    );
    queuedSessions.push('STAKEN000000001', 'STAKEN000000001', 'STAKEN000000001', 'STAKEN000000001');
    await instance.tokens.cancel(first, 'customer-1');

    await expect(instance.tokens.cancel(second, 'customer-2')).rejects.toBeInstanceOf(
      UnableToGenerateUniquePaymentIdentifiersError,
    );
    expect(await instance.storage.tokens.findById(second)).toMatchObject({
      status: TokenStatus.Active,
      cancellation_merchant_ref: null,
    });
  });

  it('signs again when the generated pair is the previous cancellation pair of the same token', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const id = await activeToken(instance, 'customer-1', '111111111');
    const previous = { merchantRef: 'RPREVIOUS000001', merchantSession: 'SPREVIOUS000001' };
    queuedReferences.push(previous.merchantRef);
    queuedSessions.push(previous.merchantSession);
    await instance.tokens.cancel(id, 'customer-1');
    await instance.handlers.handleTokenCallback(tokenCallbackRequest(signedErrorBody(previous)));
    queuedReferences.push(previous.merchantRef, 'RFRESH000000001');
    queuedSessions.push(previous.merchantSession, 'SFRESH000000001');

    const request = await instance.tokens.cancel(id, 'customer-1');
    await instance.handlers.handleTokenCallback(tokenCallbackRequest(signedErrorBody(previous)));

    expect(request).toMatchObject({
      merchantRef: 'RFRESH000000001',
      merchantSession: 'SFRESH000000001',
    });
    expect(await instance.storage.tokens.findById(id)).toMatchObject({
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: 'RFRESH000000001',
      cancellation_merchant_session: 'SFRESH000000001',
    });
  });
});
