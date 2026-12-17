import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { Token } from '../../src/infrastructure/storage/knex/models/token';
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
  vi.restoreAllMocks();
  await sisp.destroy();
});

async function post(body: Record<string, unknown>) {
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

describe('a replayed enrollment response', () => {
  it('is rejected without a second token:enrolled', async () => {
    const body = signedEnrollmentBody(enrollment);
    await post(body);
    const activated = await sisp.storage.tokens.findById(enrollment.id);

    await post(body);

    expect(eventNames()).toEqual(['token:enrolled', 'token:callback-rejected']);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.Replayed]);
    expect(await sisp.storage.tokens.findById(enrollment.id)).toEqual(activated);
  });

  it.each([
    TokenStatus.Cancelled,
    TokenStatus.Cancelling,
    TokenStatus.Failed,
  ])('does not revive a %s row', async (status) => {
    await sisp.storage.tokens.update(enrollment.id, { status });

    await post(signedEnrollmentBody(enrollment));

    expect(await sisp.storage.tokens.findById(enrollment.id)).toMatchObject({
      status,
      token: null,
      token_hash: null,
    });
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.Replayed]);
    expect(eventNames()).toEqual(['token:callback-rejected']);
  });

  it('settles two identical responses delivered together exactly once', async () => {
    const body = signedEnrollmentBody(enrollment);

    await Promise.all([post(body), post(body)]);

    expect(eventNames().sort()).toEqual(['token:callback-rejected', 'token:enrolled']);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.Replayed]);
    expect((await sisp.storage.tokens.findById(enrollment.id))?.status).toBe(TokenStatus.Active);
  });

  it('rejects a repeated error response on the row it already failed', async () => {
    const body = signedErrorBody(enrollment);
    await post(body);
    const failed = await sisp.storage.tokens.findById(enrollment.id);

    await post(body);

    expect(eventNames()).toEqual(['token:enrollment-failed', 'token:callback-rejected']);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.Replayed]);
    expect(await sisp.storage.tokens.findById(enrollment.id)).toEqual(failed);
  });

  it('does not activate a row an error response already failed', async () => {
    await post(signedErrorBody(enrollment));

    await post(signedEnrollmentBody(enrollment));

    expect((await sisp.storage.tokens.findById(enrollment.id))?.status).toBe(TokenStatus.Failed);
    expect(eventNames()).toEqual(['token:enrollment-failed', 'token:callback-rejected']);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.Replayed]);
  });
});

describe('a response for a request of another POS', () => {
  it('is rejected as a details mismatch', async () => {
    const request = { merchantRef: 'RFOREIGN', merchantSession: 'SFOREIGN' };
    await sisp.storage.tokens.create({
      pos_id: '70001',
      owner_reference: 'customer-7',
      minimum_amount_cents: 100,
      status: TokenStatus.Pending,
      enrollment_merchant_ref: request.merchantRef,
      enrollment_merchant_session: request.merchantSession,
    });

    await post(signedEnrollmentBody(request));

    const [foreign] = await sisp.storage.tokens.listByOwner('70001', 'customer-7');
    expect(foreign?.status).toBe(TokenStatus.Pending);
    expect(rejectionReasons()).toEqual([CallbackRejectionReasons.DetailsMismatch]);
  });
});

describe('a token already active on another row of the same POS', () => {
  let existing: PendingEnrollment;

  beforeEach(async () => {
    existing = await pendingEnrollment(sisp, 'customer-1');
    await post(signedEnrollmentBody(existing));
    events.length = 0;
  });

  it('fails the new row without a hash and leaves the active row alone', async () => {
    const before = await sisp.storage.tokens.findById(existing.id);

    await post(signedEnrollmentBody(enrollment, { merchantRespMessageID: 'MSG000900' }));

    expect(await sisp.storage.tokens.findById(enrollment.id)).toMatchObject({
      status: TokenStatus.Failed,
      token: null,
      token_hash: null,
      enrollment_message_id: 'MSG000900',
    });
    expect(await sisp.storage.tokens.findById(existing.id)).toEqual(before);
    expect(events).toEqual([
      {
        name: 'token:enrollment-failed',
        event: {
          token: await sisp.tokens.find(enrollment.id),
          reason: CallbackRejectionReasons.TokenAlreadyEnrolled,
        },
      },
    ]);
  });

  it('settles as a duplicate when the active row appears after the lookup', async () => {
    vi.spyOn(Token.prototype, 'findActiveByHash').mockResolvedValueOnce(null);
    const before = await sisp.storage.tokens.findById(existing.id);

    await post(signedEnrollmentBody(enrollment));

    expect(await sisp.storage.tokens.findById(enrollment.id)).toMatchObject({
      status: TokenStatus.Failed,
      token_hash: null,
    });
    expect(await sisp.storage.tokens.findById(existing.id)).toEqual(before);
    expect(eventNames()).toEqual(['token:enrollment-failed']);
  });

  it('settles as a duplicate when the unique index keeps rejecting the hash', async () => {
    vi.spyOn(Token.prototype, 'findActiveByHash').mockResolvedValue(null);
    const before = await sisp.storage.tokens.findById(existing.id);

    await post(signedEnrollmentBody(enrollment));

    expect(await sisp.storage.tokens.findById(enrollment.id)).toMatchObject({
      status: TokenStatus.Failed,
      token: null,
      token_hash: null,
    });
    expect(await sisp.storage.tokens.findById(existing.id)).toEqual(before);
    expect(events).toEqual([
      {
        name: 'token:enrollment-failed',
        event: {
          token: await sisp.tokens.find(enrollment.id),
          reason: CallbackRejectionReasons.TokenAlreadyEnrolled,
        },
      },
    ]);
  });
});
