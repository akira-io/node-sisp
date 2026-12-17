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

function rejectionReasons(): unknown[] {
  return events.map(({ name, event }) =>
    name === 'token:callback-rejected' ? (event as { reason: string }).reason : name,
  );
}

describe('a signed response outside the protocol', () => {
  it.each([
    [
      'a transaction count above two digits',
      signedEnrollmentBody,
      { maxNumberOfTransactions: '100' },
      CallbackRejectionReasons.MalformedTokenCallback,
    ],
    [
      'a maximum amount with a comma',
      signedEnrollmentBody,
      { maxAmountAllowed: '1,50' },
      CallbackRejectionReasons.MalformedTokenCallback,
    ],
    [
      'an enrollment message id above twenty characters',
      signedEnrollmentBody,
      { merchantRespMessageID: 'M'.repeat(21) },
      CallbackRejectionReasons.MalformedTokenCallback,
    ],
    [
      'an error message id above twenty characters',
      signedErrorBody,
      { merchantRespMessageID: 'M'.repeat(21) },
      CallbackRejectionReasons.MalformedTokenCallback,
    ],
    [
      'a description above one hundred characters',
      signedEnrollmentBody,
      { tokenDescription: 'D'.repeat(101) },
      CallbackRejectionReasons.MalformedTokenCallback,
    ],
    [
      'an enrollment with the payment approval code',
      signedEnrollmentBody,
      { merchantResp: 'C' },
      CallbackRejectionReasons.UnexpectedMerchantResponse,
    ],
    [
      'a maximum amount with fourteen integer digits',
      signedEnrollmentBody,
      { maxAmountAllowed: '12345678901234' },
      CallbackRejectionReasons.MalformedTokenCallback,
    ],
    [
      'a thirteen digit maximum amount beyond the safe thousandths',
      signedEnrollmentBody,
      { maxAmountAllowed: '9999999999999.999' },
      CallbackRejectionReasons.InvalidFingerprint,
    ],
    [
      'an enrollment without a PAN',
      signedEnrollmentBody,
      { merchantRespPan: '' },
      CallbackRejectionReasons.MalformedTokenCallback,
    ],
    [
      'an enrollment with a PAN shorter than four characters',
      signedEnrollmentBody,
      { merchantRespPan: '321' },
      CallbackRejectionReasons.MalformedTokenCallback,
    ],
    [
      'an enrollment with an empty merchant response',
      signedEnrollmentBody,
      { merchantResp: '' },
      CallbackRejectionReasons.UnexpectedMerchantResponse,
    ],
  ])('rejects %s before the database', async (_case, build, overrides, reason) => {
    const lookup = vi.spyOn(Token.prototype, 'findByEnrollmentRequest');
    const lock = vi.spyOn(Token.prototype, 'lockById');
    const update = vi.spyOn(Token.prototype, 'update');

    await post(build(enrollment, overrides));

    expect(lookup).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect((await sisp.storage.tokens.findById(enrollment.id))?.status).toBe(TokenStatus.Pending);
    expect(rejectionReasons()).toEqual([reason]);
  });

  it.each(['', '   '])('stores an empty description %j as null', async (tokenDescription) => {
    await post(signedEnrollmentBody(enrollment, { tokenDescription }));

    expect(await sisp.storage.tokens.findById(enrollment.id)).toMatchObject({
      status: TokenStatus.Active,
      description: null,
    });
  });

  it('accepts the protocol limits', async () => {
    await post(
      signedEnrollmentBody(enrollment, {
        maxNumberOfTransactions: '99',
        maxAmountAllowed: '9000000000000.5',
        merchantRespMessageID: 'M'.repeat(20),
        tokenDescription: 'D'.repeat(100),
      }),
    );

    expect(await sisp.storage.tokens.findById(enrollment.id)).toMatchObject({
      status: TokenStatus.Active,
      max_transactions: 99,
      max_amount_cents: 900000000000050,
      enrollment_message_id: 'M'.repeat(20),
      description: 'D'.repeat(100),
    });
  });
});
