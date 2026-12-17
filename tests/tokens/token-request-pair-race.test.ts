import { afterEach, describe, expect, it } from 'vitest';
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

function queuePairs(...pairs: { merchantRef: string; merchantSession: string }[]): void {
  queuedReferences.push(...pairs.map((pair) => pair.merchantRef));
  queuedSessions.push(...pairs.map((pair) => pair.merchantSession));
}

afterEach(async () => {
  queuedReferences.length = 0;
  queuedSessions.length = 0;
  await sisp?.destroy();
  sisp = undefined;
});

describe('token request pairs claimed by concurrent enroll and cancel', () => {
  it('never gives one pair to an enrollment and to a cancellation at once', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const id = await activeToken(instance, 'customer-1', '111111111');
    queuedReferences.push('RSHAREDPAIR0001', 'RSHAREDPAIR0001');
    queuedSessions.push('SSHAREDPAIR0001', 'SSHAREDPAIR0001');

    const [enrollment, cancellation] = await Promise.all([
      instance.tokens.enroll({ ownerReference: 'customer-2', minimumAmount: 1 }),
      instance.tokens.cancel(id, 'customer-1'),
    ]);

    expect(`${enrollment.merchantRef}${enrollment.merchantSession}`).not.toBe(
      `${cancellation.merchantRef}${cancellation.merchantSession}`,
    );
  });

  it('never reuses the pair of an earlier cancellation of the same token', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const id = await activeToken(instance, 'customer-1', '111111111');
    const first = { merchantRef: 'RFIRSTCANCEL001', merchantSession: 'SFIRSTCANCEL001' };
    const second = { merchantRef: 'RSECONDCANCEL01', merchantSession: 'SSECONDCANCEL01' };
    const fresh = { merchantRef: 'RFRESH000000001', merchantSession: 'SFRESH000000001' };
    queuePairs(first);
    await instance.tokens.cancel(id, 'customer-1');
    await instance.handlers.handleTokenCallback(tokenCallbackRequest(signedErrorBody(first)));
    queuePairs(second);
    await instance.tokens.cancel(id, 'customer-1');
    await instance.handlers.handleTokenCallback(tokenCallbackRequest(signedErrorBody(second)));
    queuePairs(first, fresh);

    const request = await instance.tokens.cancel(id, 'customer-1');

    expect(request).toMatchObject(fresh);
    expect(await instance.storage.tokens.findById(id)).toMatchObject({
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: fresh.merchantRef,
      cancellation_merchant_session: fresh.merchantSession,
    });
  });

  it('never gives an enrollment the pair of a cancellation the token no longer records', async () => {
    const instance = await sispWithQueuedIdentifiers();
    const id = await activeToken(instance, 'customer-1', '111111111');
    const replaced = { merchantRef: 'RREPLACED00001X', merchantSession: 'SREPLACED00001X' };
    const fresh = { merchantRef: 'RFRESH000000001', merchantSession: 'SFRESH000000001' };
    queuePairs(replaced);
    await instance.tokens.cancel(id, 'customer-1');
    await instance.handlers.handleTokenCallback(tokenCallbackRequest(signedErrorBody(replaced)));
    await instance.tokens.cancel(id, 'customer-1');
    queuePairs(replaced, fresh);

    const request = await instance.tokens.enroll({
      ownerReference: 'customer-2',
      minimumAmount: 1,
    });

    expect(request).toMatchObject(fresh);
  });
});
