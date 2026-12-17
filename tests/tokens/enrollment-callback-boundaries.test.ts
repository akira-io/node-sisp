import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import {
  createTokenSisp,
  enrollmentFingerprint,
  type PendingEnrollment,
  pendingEnrollment,
  type RecordedEvent,
  recordEvents,
  signedEnrollmentBody,
  tokenCallbackRequest,
} from '../helpers/token-enrollment-callback';

const SECRET = computeToken('TEST_POS_AUT_CODE');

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

describe('a digit moved across a field boundary the fingerprint does not separate', () => {
  it.each([
    [
      'from the token into the description',
      { token: '123456789', tokenDescription: 'card' },
      { token: '12345678', tokenDescription: '9card' },
    ],
    [
      'from the description into the token',
      { token: '123456789', tokenDescription: '7card' },
      { token: '1234567897', tokenDescription: 'card' },
    ],
    [
      'from the token into the timestamp',
      { token: '123456789', merchantRespTimeStamp: '2026-12-17 10:00:05' },
      { token: '23456789', merchantRespTimeStamp: '2026-12-17 10:00:051' },
    ],
    [
      'from the timestamp into the token',
      { token: '123456789', merchantRespTimeStamp: '2026-12-17 10:00:05' },
      { token: '5123456789', merchantRespTimeStamp: '2026-12-17 10:00:0' },
    ],
    [
      'from the transaction id into the timestamp',
      { merchantRespTid: '42', merchantRespTimeStamp: '2026-12-17 10:00:05' },
      { merchantRespTid: '4', merchantRespTimeStamp: '22026-12-17 10:00:05' },
    ],
  ])('is refused when moved %s', async (_case, original, shifted) => {
    const signed = signedEnrollmentBody(enrollment, original);
    const moved = { ...signed, ...shifted };

    expect(enrollmentFingerprint(SECRET, moved)).toBe(signed.resultFingerPrint);

    await sisp.handlers.handleTokenCallback(tokenCallbackRequest(moved));

    expect(await sisp.storage.tokens.findById(enrollment.id)).toMatchObject({
      status: TokenStatus.Pending,
      token: null,
    });
    expect(events.map(({ name }) => name)).toEqual(['token:callback-rejected']);
    expect(events[0]?.event).toMatchObject({
      reason: CallbackRejectionReasons.MalformedTokenCallback,
    });
  });
});
