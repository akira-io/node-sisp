import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import {
  type CancellingToken,
  cancellingToken,
  signedCancellationBody,
} from '../helpers/token-cancellation-callback';
import {
  createTokenSisp,
  type RecordedEvent,
  recordEvents,
  signedErrorBody,
  tokenCallbackRequest,
} from '../helpers/token-enrollment-callback';

let sisp: Sisp;
let cancellation: CancellingToken;
let events: RecordedEvent[];

beforeEach(async () => {
  sisp = await createTokenSisp();
  cancellation = await cancellingToken(sisp);
  events = recordEvents(sisp);
});

afterEach(async () => {
  await sisp.destroy();
});

function post(body: Record<string, unknown>) {
  return sisp.handlers.handleTokenCallback(tokenCallbackRequest(body));
}

function row() {
  return sisp.storage.tokens.findById(cancellation.id);
}

function rejection(reason: string) {
  return {
    name: 'token:callback-rejected',
    event: {
      reason,
      merchantRef: cancellation.merchantRef,
      merchantSession: cancellation.merchantSession,
    },
  };
}

describe('a verified cancellation response', () => {
  it('cancels the row and forgets the token and its hash', async () => {
    await post(signedCancellationBody(cancellation));

    const cancelled = await row();

    expect(cancelled).toMatchObject({
      status: TokenStatus.Cancelled,
      token: null,
      token_hash: null,
      cancellation_message_id: 'MSG000901',
    });
    expect(cancelled?.cancelled_at).not.toBeNull();
  });

  it('emits token:cancelled with the summary and no reason', async () => {
    await post(signedCancellationBody(cancellation));

    expect(events).toEqual([
      {
        name: 'token:cancelled',
        event: { token: await sisp.tokens.find(cancellation.id), reason: null },
      },
    ]);
  });

  it('accepts a response without an amount', async () => {
    const body = signedCancellationBody(cancellation, { merchantRespPurchaseAmount: undefined });

    expect('merchantRespPurchaseAmount' in body).toBe(false);

    await post(body);

    expect((await row())?.status).toBe(TokenStatus.Cancelled);
  });

  it('redirects to the configured redirect url', async () => {
    expect(await post(signedCancellationBody(cancellation))).toEqual({
      type: 'redirect',
      location: sisp.config.redirectUrl,
    });
  });
});

describe('an unauthenticated cancellation response', () => {
  it.each([
    ['a forged fingerprint', { resultFingerPrint: 'forged' }],
    ['another merchant secret', null],
  ])('rejects %s and keeps the row cancelling', async (_case, overrides) => {
    const body =
      overrides === null
        ? signedCancellationBody(cancellation, {}, computeToken('ANOTHER_POS_AUT_CODE'))
        : { ...signedCancellationBody(cancellation), ...overrides };

    await post(body);

    expect((await row())?.status).toBe(TokenStatus.Cancelling);
    expect((await row())?.token).not.toBeNull();
    expect(events).toEqual([rejection(CallbackRejectionReasons.InvalidFingerprint)]);
  });
});

describe('a cancellation response outside the protocol', () => {
  it.each(['C', '00', ''])('rejects merchantResp %j as unexpected', async (merchantResp) => {
    await post(signedCancellationBody(cancellation, { merchantResp }));

    expect((await row())?.status).toBe(TokenStatus.Cancelling);
    expect(events).toEqual([rejection(CallbackRejectionReasons.UnexpectedMerchantResponse)]);
  });

  it.each([
    ['a message id over twenty characters', { merchantRespMessageID: 'M'.repeat(21) }],
    ['a timestamp in another format', { merchantRespTimeStamp: '17/12/2026 11:00:05' }],
  ])('rejects %s as malformed', async (_case, overrides) => {
    await post(signedCancellationBody(cancellation, overrides));

    expect((await row())?.status).toBe(TokenStatus.Cancelling);
    expect(events).toEqual([rejection(CallbackRejectionReasons.MalformedTokenCallback)]);
  });

  it('rejects messageType B as an unsupported token callback', async () => {
    await post(signedCancellationBody(cancellation, { messageType: 'B' }));

    expect((await row())?.status).toBe(TokenStatus.Cancelling);
    expect(events).toEqual([rejection(CallbackRejectionReasons.UnsupportedTokenCallback)]);
  });
});

describe('a cancellation error response', () => {
  it('returns the row to active and emits token:cancellation-failed', async () => {
    await post(signedErrorBody(cancellation));

    const restored = await row();

    expect(restored).toMatchObject({
      status: TokenStatus.Active,
      cancellation_message_id: 'MSG000778',
      cancelled_at: null,
    });
    expect(restored?.token?.startsWith('sisp.v2:')).toBe(true);
    expect(events).toEqual([
      {
        name: 'token:cancellation-failed',
        event: { token: await sisp.tokens.find(cancellation.id), reason: 'E42' },
      },
    ]);
  });

  it('reports gateway_error when the error code is empty', async () => {
    await post(signedErrorBody(cancellation, { merchantRespErrorCode: '' }));

    expect(events[0]?.event).toMatchObject({ reason: 'gateway_error' });
  });

  it('lets the token be cancelled again afterwards', async () => {
    await post(signedErrorBody(cancellation));

    const request = await sisp.tokens.cancel(cancellation.id, 'customer-42');

    expect(request.transactionCode).toBe('7');
    expect((await row())?.status).toBe(TokenStatus.Cancelling);
  });
});
