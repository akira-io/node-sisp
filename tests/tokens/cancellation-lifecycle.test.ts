import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { Token } from '../../src/infrastructure/storage/knex/models/token';
import { requireKnex } from '../helpers/knex';
import {
  activeToken,
  type CancellingToken,
  cancellingToken,
  signedCancellationBody,
} from '../helpers/token-cancellation-callback';
import {
  createTokenSisp,
  ISSUED_TOKEN,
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
  vi.restoreAllMocks();
  await sisp.destroy();
});

function post(body: Record<string, unknown>) {
  return sisp.handlers.handleTokenCallback(tokenCallbackRequest(body));
}

function userCancelled(pair: Pick<CancellingToken, 'merchantRef' | 'merchantSession'>) {
  return post({ ...pair, userCancelled: 'true' });
}

describe('a user cancellation of a token cancellation', () => {
  it('returns the row to active and changes nothing else', async () => {
    const before = await sisp.storage.tokens.findById(cancellation.id);

    const response = await userCancelled(cancellation);

    expect(response).toEqual({ type: 'redirect', location: sisp.config.redirectUrl });
    expect(await sisp.storage.tokens.findById(cancellation.id)).toEqual({
      ...before,
      status: TokenStatus.Active,
      updated_at: expect.anything(),
    });
  });

  it('emits token:cancellation-failed with user_cancelled', async () => {
    await userCancelled(cancellation);

    expect(events).toEqual([
      {
        name: 'token:cancellation-failed',
        event: {
          token: await sisp.tokens.find(cancellation.id),
          reason: CallbackRejectionReasons.UserCancelled,
        },
      },
    ]);
  });

  it('leaves a cancelled row cancelled', async () => {
    await post(signedCancellationBody(cancellation));
    events.length = 0;

    await userCancelled(cancellation);

    expect((await sisp.storage.tokens.findById(cancellation.id))?.status).toBe(
      TokenStatus.Cancelled,
    );
    expect(events).toEqual([]);
  });
});

describe('a user cancellation the database cannot record', () => {
  it('reports the side effect and still redirects', async () => {
    const onSideEffectError = vi.fn();
    const failing = await createTokenSisp({ onSideEffectError });

    try {
      const pending = await cancellingToken(failing);
      const failure = new Error('database unavailable');
      vi.spyOn(Token.prototype, 'findByCancellationRequest').mockRejectedValue(failure);

      expect(
        await failing.handlers.handleTokenCallback(
          tokenCallbackRequest({ ...pending, userCancelled: 'true' }),
        ),
      ).toEqual({ type: 'redirect', location: failing.config.redirectUrl });
      expect(onSideEffectError).toHaveBeenCalledExactlyOnceWith(
        'restore_user_cancelled_token_cancellation',
        failure,
      );
    } finally {
      await failing.destroy();
    }
  });
});

describe('a cancelled token', () => {
  it('can be enrolled again and activates', async () => {
    await post(signedCancellationBody(cancellation));

    const again = await activeToken(sisp, 'customer-42', ISSUED_TOKEN);

    expect((await sisp.storage.tokens.findById(again))?.status).toBe(TokenStatus.Active);
    expect(events.map(({ name }) => name)).toEqual(['token:cancelled', 'token:enrolled']);
  });
});

describe('the cancelled token', () => {
  it('never appears in the events, the HTTP responses or the raw rows', async () => {
    const responses = [
      await post({ ...signedCancellationBody(cancellation), resultFingerPrint: 'forged' }),
      await post(signedErrorBody(cancellation)),
    ];
    const again = await sisp.tokens.cancel(cancellation.id, 'customer-42');
    responses.push(await post(signedCancellationBody(again)));

    const rows = await requireKnex(sisp)(sisp.config.tables.tokens).select('*');

    expect(events.map(({ name }) => name)).toEqual([
      'token:callback-rejected',
      'token:cancellation-failed',
      'token:cancelled',
    ]);
    expect(JSON.stringify(events)).not.toContain(ISSUED_TOKEN);
    expect(JSON.stringify(responses)).not.toContain(ISSUED_TOKEN);
    expect(JSON.stringify(rows)).not.toContain(ISSUED_TOKEN);
    expect(rows).toEqual([expect.objectContaining({ token: null, token_hash: null })]);
  });
});
