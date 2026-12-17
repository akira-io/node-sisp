import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

describe('a verified cancellation response', () => {
  it('cancels a row a user cancellation had returned to active', async () => {
    await post({ ...cancellation, userCancelled: 'true' });
    expect((await row())?.status).toBe(TokenStatus.Active);

    await post(signedCancellationBody(cancellation));

    expect(await row()).toMatchObject({
      status: TokenStatus.Cancelled,
      token: null,
      token_hash: null,
    });
    expect(events.map(({ name }) => name)).toEqual([
      'token:cancellation-failed',
      'token:cancelled',
    ]);
  });

  it('cancels a row an error response had returned to active', async () => {
    await post(signedErrorBody(cancellation));

    await post(signedCancellationBody(cancellation));

    expect((await row())?.status).toBe(TokenStatus.Cancelled);
  });

  it('is a replay once the row is cancelled', async () => {
    await post(signedCancellationBody(cancellation));
    events.length = 0;

    await post(signedCancellationBody(cancellation, { merchantRespMessageID: 'MSG000902' }));

    expect((await row())?.cancellation_message_id).toBe('MSG000901');
    expect(events).toMatchObject([
      { name: 'token:callback-rejected', event: { reason: CallbackRejectionReasons.Replayed } },
    ]);
  });
});

describe('an error response for a row already back to active', () => {
  it('is a replay', async () => {
    await post(signedErrorBody(cancellation));
    events.length = 0;

    await post(signedErrorBody(cancellation));

    expect(events).toMatchObject([
      { name: 'token:callback-rejected', event: { reason: CallbackRejectionReasons.Replayed } },
    ]);
  });
});
