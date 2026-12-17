import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import { Token } from '../../src/infrastructure/storage/knex/models/token';
import { requireKnex } from '../helpers/knex';
import {
  createTokenSisp,
  type PendingEnrollment,
  pendingEnrollment,
  type RecordedEvent,
  recordEvents,
  signedEnrollmentBody,
  signedErrorBody,
  tokenCallbackRequest,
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

async function post(body: Record<string, unknown>) {
  return sisp.handlers.handleTokenCallback(tokenCallbackRequest(body));
}

async function row() {
  return sisp.storage.tokens.findById(enrollment.id);
}

function rejection(reason: string) {
  return {
    name: 'token:callback-rejected',
    event: {
      reason,
      merchantRef: enrollment.merchantRef,
      merchantSession: enrollment.merchantSession,
    },
  };
}

describe('a verified enrollment response', () => {
  it('activates the pending row with the sealed token and its limits', async () => {
    await post(signedEnrollmentBody(enrollment));

    const activated = await row();

    expect(activated).toMatchObject({
      status: TokenStatus.Active,
      description: 'Synthetic card',
      pan_last4: '4321',
      max_transactions: 12,
      max_amount_cents: 150050,
      limit_date: '2027-03-31',
      enrollment_message_id: 'MSG000777',
    });
    expect(activated?.activated_at).not.toBeNull();
    expect(activated?.token?.startsWith('sisp.v2:')).toBe(true);
    expect(activated?.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('emits token:enrolled with the summary and no reason', async () => {
    await post(signedEnrollmentBody(enrollment));

    expect(events).toEqual([
      {
        name: 'token:enrolled',
        event: {
          token: await sisp.tokens.find(enrollment.id),
          reason: null,
        },
      },
    ]);
  });

  it('redirects to the configured redirect url', async () => {
    expect(await post(signedEnrollmentBody(enrollment))).toEqual({
      type: 'redirect',
      location: sisp.config.redirectUrl,
    });
  });

  it.each([
    ['1000.555', 100055],
    [' 20.125 ', 2012],
    ['20.129', 2012],
    ['1500.5', 150050],
  ])('stores the maximum amount %j as %i cents, dropping the half cent', async (amount, cents) => {
    await post(signedEnrollmentBody(enrollment, { maxAmountAllowed: amount }));

    expect((await row())?.max_amount_cents).toBe(cents);
  });
});

describe('an unauthenticated or malformed enrollment response', () => {
  it.each([
    ['a forged fingerprint', { resultFingerPrint: 'forged' }],
    ['another merchant secret', null],
  ])('rejects %s and keeps the row pending', async (_case, overrides) => {
    const body =
      overrides === null
        ? signedEnrollmentBody(enrollment, {}, computeToken('ANOTHER_POS_AUT_CODE'))
        : { ...signedEnrollmentBody(enrollment), ...overrides };

    await post(body);

    expect((await row())?.status).toBe(TokenStatus.Pending);
    expect((await row())?.token).toBeNull();
    expect(events).toEqual([rejection(CallbackRejectionReasons.InvalidFingerprint)]);
  });

  it.each([
    ['a malformed limitDate', { limitDate: '2027-02-30' }],
    ['a limitDate in another format', { limitDate: '31/03/2027' }],
    ['an empty maxAmountAllowed', { maxAmountAllowed: '' }],
    ['an empty token', { token: '' }],
  ])('rejects %s without activating', async (_case, overrides) => {
    await post(signedEnrollmentBody(enrollment, overrides));

    expect(await row()).toMatchObject({ status: TokenStatus.Pending, token: null });
    expect(events).toEqual([rejection(CallbackRejectionReasons.MalformedTokenCallback)]);
  });

  it('rejects a response for an unknown request without creating a row', async () => {
    const unknown = { merchantRef: 'R99999999999999', merchantSession: 'S99999999999999' };

    await post(signedEnrollmentBody(unknown));

    expect(await requireKnex(sisp)(sisp.config.tables.tokens).count({ rows: '*' })).toEqual([
      { rows: 1 },
    ]);
    expect((await row())?.status).toBe(TokenStatus.Pending);
    expect(events).toEqual([
      {
        name: 'token:callback-rejected',
        event: { reason: CallbackRejectionReasons.UnknownTokenRequest, ...unknown },
      },
    ]);
  });

  it.each([
    'C',
    'B',
    '8',
    '',
  ])('rejects messageType %j as an unsupported token callback', async (messageType) => {
    await post(signedEnrollmentBody(enrollment, { messageType }));

    expect((await row())?.status).toBe(TokenStatus.Pending);
    expect(events).toEqual([rejection(CallbackRejectionReasons.UnsupportedTokenCallback)]);
  });
});

describe('an enrollment error response', () => {
  it('fails the pending row and emits token:enrollment-failed with the error code', async () => {
    await post(signedErrorBody(enrollment));

    const failed = await row();

    expect(failed).toMatchObject({
      status: TokenStatus.Failed,
      token: null,
      token_hash: null,
      enrollment_message_id: 'MSG000778',
    });
    expect(events).toEqual([
      {
        name: 'token:enrollment-failed',
        event: { token: await sisp.tokens.find(enrollment.id), reason: 'E42' },
      },
    ]);
  });

  it('rejects an error response with a forged fingerprint', async () => {
    await post({ ...signedErrorBody(enrollment), resultFingerPrint: 'forged' });

    expect((await row())?.status).toBe(TokenStatus.Pending);
    expect(events).toEqual([rejection(CallbackRejectionReasons.InvalidFingerprint)]);
  });
});

describe('an enrollment error response without an error code', () => {
  it('fails the row with the gateway_error reason', async () => {
    await post(signedErrorBody(enrollment, { merchantRespErrorCode: '' }));

    expect(events).toEqual([
      {
        name: 'token:enrollment-failed',
        event: { token: await sisp.tokens.find(enrollment.id), reason: 'gateway_error' },
      },
    ]);
  });
});

describe('a cancelled enrollment', () => {
  it('fails the pending row with user_cancelled and redirects', async () => {
    const response = await post({
      merchantRef: enrollment.merchantRef,
      merchantSession: enrollment.merchantSession,
      userCancelled: 'true',
    });

    expect(response).toEqual({ type: 'redirect', location: sisp.config.redirectUrl });
    expect(await row()).toMatchObject({ status: TokenStatus.Failed, token_hash: null });
    expect(events).toEqual([
      {
        name: 'token:enrollment-failed',
        event: {
          token: await sisp.tokens.find(enrollment.id),
          reason: CallbackRejectionReasons.UserCancelled,
        },
      },
    ]);
  });

  it('leaves an active row untouched', async () => {
    await post(signedEnrollmentBody(enrollment));
    events.length = 0;

    await post({
      merchantRef: enrollment.merchantRef,
      merchantSession: enrollment.merchantSession,
      userCancelled: '1',
    });

    expect((await row())?.status).toBe(TokenStatus.Active);
    expect(events).toEqual([]);
  });

  it('ignores a cancellation for an unknown request', async () => {
    await post({ merchantRef: 'R1', merchantSession: 'S1', userCancelled: 'true' });

    expect((await row())?.status).toBe(TokenStatus.Pending);
    expect(events).toEqual([]);
  });
});

describe('a cancellation the database cannot record', () => {
  it('reports the side effect and still redirects', async () => {
    const onSideEffectError = vi.fn();
    const failing = await createTokenSisp({ onSideEffectError });
    const pending = await pendingEnrollment(failing);
    const failure = new Error('database unavailable');
    vi.spyOn(Token.prototype, 'findByEnrollmentRequest').mockRejectedValue(failure);

    try {
      const response = await failing.handlers.handleTokenCallback(
        tokenCallbackRequest({ ...pending, userCancelled: 'true' }),
      );

      expect(response).toEqual({ type: 'redirect', location: failing.config.redirectUrl });
      expect(onSideEffectError).toHaveBeenCalledExactlyOnceWith(
        'fail_user_cancelled_token_enrollment',
        failure,
      );
    } finally {
      vi.restoreAllMocks();
      await failing.destroy();
    }
  });
});

describe('a GET on the token callback', () => {
  it('redirects without touching the row', async () => {
    const response = await sisp.handlers.handleTokenCallback(
      tokenCallbackRequest(signedEnrollmentBody(enrollment), 'GET'),
    );

    expect(response).toEqual({ type: 'redirect', location: sisp.config.redirectUrl });
    expect((await row())?.status).toBe(TokenStatus.Pending);
    expect(events).toEqual([]);
  });
});
