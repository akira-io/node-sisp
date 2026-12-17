import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import {
  createTokenSisp,
  type PendingEnrollment,
  pendingEnrollment,
  type RecordedEvent,
  recordEvents,
} from '../helpers/token-enrollment-callback';

let sisp: Sisp;
let enrollment: PendingEnrollment;
let events: RecordedEvent[];

beforeEach(async () => {
  sisp = await createTokenSisp();
  enrollment = await pendingEnrollment(sisp);
  events = recordEvents(sisp);
});

afterEach(async () => {
  await sisp.destroy();
});

describe('a user cancellation on the token callback', () => {
  it('fails the pending row when it arrives as a GET query', async () => {
    const response = await sisp.handlers.handleTokenCallback({
      ip: '10.0.0.1',
      method: 'GET',
      path: '/sisp/tokens/callback',
      headers: {},
      query: {
        merchantRef: enrollment.merchantRef,
        merchantSession: enrollment.merchantSession,
        UserCancelled: 'true',
      },
      body: {},
    });

    expect(response).toEqual({ type: 'redirect', location: sisp.config.redirectUrl });
    expect((await sisp.storage.tokens.findById(enrollment.id))?.status).toBe(TokenStatus.Failed);
    expect(events[0]?.event).toMatchObject({ reason: CallbackRejectionReasons.UserCancelled });
  });

  it('writes nothing to a pending row of another POS', async () => {
    const foreign = await sisp.storage.tokens.create({
      pos_id: '70001',
      owner_reference: 'customer-7',
      minimum_amount_cents: 100,
      status: TokenStatus.Pending,
      enrollment_merchant_ref: 'RFOREIGNCANCEL',
      enrollment_merchant_session: 'SFOREIGNCANCEL',
    });

    await sisp.handlers.handleTokenCallback({
      ip: '10.0.0.1',
      method: 'POST',
      path: '/sisp/tokens/callback',
      headers: {},
      query: {},
      body: {
        merchantRef: 'RFOREIGNCANCEL',
        merchantSession: 'SFOREIGNCANCEL',
        userCancelled: 'true',
      },
    });

    expect(await sisp.storage.tokens.findById(foreign.id)).toEqual(foreign);
    expect(events).toEqual([]);
  });
});
