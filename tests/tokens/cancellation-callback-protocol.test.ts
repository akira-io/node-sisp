import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { Token } from '../../src/infrastructure/storage/knex/models/token';
import {
  type CancellingToken,
  cancellingToken,
  signedCancellationBody,
} from '../helpers/token-cancellation-callback';
import {
  createTokenSisp,
  type RecordedEvent,
  recordEvents,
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

describe('a cancellation response refused by its own content', () => {
  it.each([
    [
      'a forged fingerprint',
      () => ({ ...signedCancellationBody(cancellation), resultFingerPrint: 'forged' }),
      CallbackRejectionReasons.InvalidFingerprint,
    ],
    [
      'a message id over twenty characters',
      () => signedCancellationBody(cancellation, { merchantRespMessageID: 'M'.repeat(21) }),
      CallbackRejectionReasons.MalformedTokenCallback,
    ],
    [
      'a merchant response other than 0',
      () => signedCancellationBody(cancellation, { merchantResp: '00' }),
      CallbackRejectionReasons.UnexpectedMerchantResponse,
    ],
    [
      'a timestamp in another format',
      () => signedCancellationBody(cancellation, { merchantRespTimeStamp: '17/12/2026 11:00:05' }),
      CallbackRejectionReasons.MalformedTokenCallback,
    ],
    [
      'a B response',
      () => signedCancellationBody(cancellation, { messageType: 'B' }),
      CallbackRejectionReasons.UnsupportedTokenCallback,
    ],
  ])('rejects %s before the database', async (_case, build, reason) => {
    const body = build();
    const cancellationLookup = vi.spyOn(Token.prototype, 'findByCancellationRequest');
    const enrollmentLookup = vi.spyOn(Token.prototype, 'findByEnrollmentRequest');
    const lock = vi.spyOn(Token.prototype, 'lockById');
    const update = vi.spyOn(Token.prototype, 'update');

    await sisp.handlers.handleTokenCallback(tokenCallbackRequest(body));

    expect(cancellationLookup).not.toHaveBeenCalled();
    expect(enrollmentLookup).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect((await sisp.storage.tokens.findById(cancellation.id))?.status).toBe(
      TokenStatus.Cancelling,
    );
    expect(events).toMatchObject([{ name: 'token:callback-rejected', event: { reason } }]);
  });

  it('looks the cancellation pair up for a valid response', async () => {
    const cancellationLookup = vi.spyOn(Token.prototype, 'findByCancellationRequest');

    await sisp.handlers.handleTokenCallback(
      tokenCallbackRequest(signedCancellationBody(cancellation)),
    );

    expect(cancellationLookup).toHaveBeenCalledWith(
      cancellation.merchantRef,
      cancellation.merchantSession,
    );
    expect((await sisp.storage.tokens.findById(cancellation.id))?.status).toBe(
      TokenStatus.Cancelled,
    );
  });
});
