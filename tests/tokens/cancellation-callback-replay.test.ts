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
  signedEnrollmentBody,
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

function eventNames(): string[] {
  return events.map(({ name }) => name);
}

function rejectionReasons(): unknown[] {
  return events
    .filter(({ name }) => name === 'token:callback-rejected')
    .map(({ event }) => (event as { reason: string }).reason);
}

async function enrollmentPair() {
  const stored = await sisp.storage.tokens.findById(cancellation.id);

  return {
    merchantRef: stored?.enrollment_merchant_ref ?? '',
    merchantSession: stored?.enrollment_merchant_session ?? '',
  };
}

describe('a replayed cancellation response', () => {
  it('is rejected without a second token:cancelled', async () => {
    const body = signedCancellationBody(cancellation);
    await post(body);
    const cancelled = await sisp.storage.tokens.findById(cancellation.id);

    await post(body);

    expect(eventNames()).toEqual(['token:cancelled', 'token:callback-rejected']);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.Replayed]);
    expect(await sisp.storage.tokens.findById(cancellation.id)).toEqual(cancelled);
  });

  it('settles two identical responses delivered together exactly once', async () => {
    const body = signedCancellationBody(cancellation);

    await Promise.all([post(body), post(body)]);

    expect(eventNames().filter((name) => name === 'token:cancelled')).toHaveLength(1);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.Replayed]);
  });

  it('does not reactivate a cancelled row with a later error response', async () => {
    await post(signedCancellationBody(cancellation));

    await post(signedErrorBody(cancellation));

    expect((await sisp.storage.tokens.findById(cancellation.id))?.status).toBe(
      TokenStatus.Cancelled,
    );
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.Replayed]);
  });

  it.each([
    TokenStatus.Pending,
    TokenStatus.Failed,
  ])('does not cancel a row that is %s', async (status) => {
    await sisp.storage.tokens.update(cancellation.id, { status });

    await post(signedCancellationBody(cancellation));

    expect((await sisp.storage.tokens.findById(cancellation.id))?.status).toBe(status);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.Replayed]);
  });
});

describe('a cancellation response matched against the wrong request', () => {
  it('rejects a C carrying the enrollment identifiers as a details mismatch', async () => {
    const before = await sisp.storage.tokens.findById(cancellation.id);

    await post(signedCancellationBody(await enrollmentPair()));

    expect(await sisp.storage.tokens.findById(cancellation.id)).toEqual(before);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.DetailsMismatch]);
  });

  it('rejects an A carrying the cancellation identifiers as an unknown request', async () => {
    await post(signedEnrollmentBody(cancellation));

    expect((await sisp.storage.tokens.findById(cancellation.id))?.status).toBe(
      TokenStatus.Cancelling,
    );
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.UnknownTokenRequest]);
  });

  it('rejects a C for identifiers nobody issued as an unknown request', async () => {
    await post(
      signedCancellationBody({ merchantRef: 'R99999999999999', merchantSession: 'S9999999999' }),
    );

    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.UnknownTokenRequest]);
  });

  it('rejects a C for a row of another point of sale as a details mismatch', async () => {
    const foreign = await sisp.storage.tokens.create({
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

    await post(
      signedCancellationBody({
        merchantRef: 'RFOREIGNCANCEL',
        merchantSession: 'SFOREIGNCANCEL',
      }),
    );

    expect(await sisp.storage.tokens.findById(foreign.id)).toEqual(foreign);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.DetailsMismatch]);
  });
});
