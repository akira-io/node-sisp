import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoredTokenUnavailableError } from '../../src';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import {
  type CancellingToken,
  cancellingToken,
  signedCancellationBody,
} from '../helpers/token-cancellation-callback';
import {
  createTokenSisp,
  type RecordedEvent,
  recordEvents,
  tokenCallbackRequest,
} from '../helpers/token-enrollment-callback';

let sisp: Sisp;
let first: CancellingToken;
let events: RecordedEvent[];

beforeEach(async () => {
  sisp = await createTokenSisp();
  first = await cancellingToken(sisp);
  events = recordEvents(sisp);
});

afterEach(async () => {
  await sisp.destroy();
});

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function post(body: Record<string, unknown>) {
  return sisp.handlers.handleTokenCallback(tokenCallbackRequest(body));
}

function rejectionReasons(): unknown[] {
  return events
    .filter(({ name }) => name === 'token:callback-rejected')
    .map(({ event }) => (event as { reason: string }).reason);
}

describe('a cancellation left without an answer', () => {
  it('records when the cancellation was requested', async () => {
    const row = await sisp.storage.tokens.findById(first.id);

    expect(Date.now() - Date.parse(row?.updated_at ?? '')).toBeLessThan(60_000);
  });

  it('is signed again with a new pair once older than the default thirty minutes', async () => {
    await sisp.storage.tokens.update(first.id, { updated_at: minutesAgo(31) });

    const request = await sisp.tokens.cancel(first.id, 'customer-42');
    const row = await sisp.storage.tokens.findById(first.id);

    expect(request.merchantRef).not.toBe(first.merchantRef);
    expect(row).toMatchObject({
      status: TokenStatus.Cancelling,
      cancellation_merchant_ref: request.merchantRef,
      cancellation_merchant_session: request.merchantSession,
    });
    expect(Date.now() - Date.parse(row?.updated_at ?? '')).toBeLessThan(60_000);
  });

  it('is refused while younger than the limit', async () => {
    await sisp.storage.tokens.update(first.id, { updated_at: minutesAgo(29) });

    await expect(sisp.tokens.cancel(first.id, 'customer-42')).rejects.toBeInstanceOf(
      StoredTokenUnavailableError,
    );
  });

  it('ignores a C for the abandoned pair and settles the C for the new one', async () => {
    await sisp.storage.tokens.update(first.id, { updated_at: minutesAgo(31) });
    const second = await sisp.tokens.cancel(first.id, 'customer-42');

    await post(signedCancellationBody(first));

    expect((await sisp.storage.tokens.findById(first.id))?.status).toBe(TokenStatus.Cancelling);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.UnknownTokenRequest]);

    await post(signedCancellationBody(second));

    expect((await sisp.storage.tokens.findById(first.id))?.status).toBe(TokenStatus.Cancelled);
    expect(events.map(({ name }) => name)).toContain('token:cancelled');
  });
});

describe('tokens.staleCancellationMinutes', () => {
  it('moves the limit', async () => {
    const quick = await createTokenSisp({ tokens: { staleCancellationMinutes: 5 } });

    try {
      const pending = await cancellingToken(quick);
      await quick.storage.tokens.update(pending.id, { updated_at: minutesAgo(6) });

      const request = await quick.tokens.cancel(pending.id, 'customer-42');

      expect(request.transactionCode).toBe('7');
    } finally {
      await quick.destroy();
    }
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects %d as the limit', async (minutes) => {
    await expect(
      createTokenSisp({ tokens: { staleCancellationMinutes: minutes } }),
    ).rejects.toThrow('tokens.staleCancellationMinutes');
  });
});
