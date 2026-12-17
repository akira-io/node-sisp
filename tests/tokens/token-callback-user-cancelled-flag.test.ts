import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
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

function postSigned(query: Record<string, unknown>, body: Record<string, unknown>) {
  return sisp.handlers.handleTokenCallback({
    ip: '10.0.0.1',
    method: 'POST',
    path: '/sisp/tokens/callback',
    headers: {},
    query,
    body,
  });
}

describe('a signed response carrying a UserCancelled flag', () => {
  it('runs the pipeline when the flag is in the query', async () => {
    await postSigned({ UserCancelled: 'true' }, signedCancellationBody(cancellation));

    expect((await sisp.storage.tokens.findById(cancellation.id))?.status).toBe(
      TokenStatus.Cancelled,
    );
    expect(events.map(({ name }) => name)).toEqual(['token:cancelled']);
  });

  it('runs the pipeline when the flag is in the body', async () => {
    await postSigned({}, { ...signedCancellationBody(cancellation), userCancelled: 'true' });

    expect((await sisp.storage.tokens.findById(cancellation.id))?.status).toBe(
      TokenStatus.Cancelled,
    );
  });

  it('still treats a POST without a fingerprint as a user cancellation', async () => {
    await postSigned({ UserCancelled: 'true' }, { ...cancellation, messageType: 'C' });

    expect((await sisp.storage.tokens.findById(cancellation.id))?.status).toBe(TokenStatus.Active);
  });
});
