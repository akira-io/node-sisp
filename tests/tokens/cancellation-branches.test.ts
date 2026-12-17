import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { type CancellingToken, cancellingToken } from '../helpers/token-cancellation-callback';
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

function foreignCancellingRow() {
  return sisp.storage.tokens.create({
    pos_id: '70001',
    owner_reference: 'customer-7',
    minimum_amount_cents: 100,
    status: TokenStatus.Cancelling,
    enrollment_merchant_ref: 'RFOREIGN',
    enrollment_merchant_session: 'SFOREIGN',
    cancellation_merchant_ref: 'RFOREIGNCANCEL',
    cancellation_merchant_session: 'SFOREIGNCANCEL',
    token: 'sisp.v2:foreign',
    token_hash: 'f'.repeat(64),
  });
}

const foreignPair = { merchantRef: 'RFOREIGNCANCEL', merchantSession: 'SFOREIGNCANCEL' };

describe('an error response for a cancellation of another point of sale', () => {
  it('is a details mismatch and leaves the row cancelling', async () => {
    const foreign = await foreignCancellingRow();

    await post(signedErrorBody(foreignPair));

    expect(await sisp.storage.tokens.findById(foreign.id)).toEqual(foreign);
    expect(events).toMatchObject([
      {
        name: 'token:callback-rejected',
        event: { reason: CallbackRejectionReasons.DetailsMismatch },
      },
    ]);
  });
});

describe('a user cancellation of a cancellation', () => {
  it.each([
    ['an empty ref', () => ({ merchantRef: '', merchantSession: cancellation.merchantSession })],
    ['an empty session', () => ({ merchantRef: cancellation.merchantRef, merchantSession: ' ' })],
  ])('ignores %s', async (_case, pair) => {
    await post({ ...pair(), userCancelled: 'true' });

    expect((await sisp.storage.tokens.findById(cancellation.id))?.status).toBe(
      TokenStatus.Cancelling,
    );
    expect(events).toEqual([]);
  });

  it('writes nothing to a row of another point of sale', async () => {
    const foreign = await foreignCancellingRow();

    await post({ ...foreignPair, userCancelled: 'true' });

    expect(await sisp.storage.tokens.findById(foreign.id)).toEqual(foreign);
    expect(events).toEqual([]);
  });
});
