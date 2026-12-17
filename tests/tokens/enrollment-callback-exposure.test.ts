import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { TokenVault } from '../../src/application/tokens/token-vault';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { requireKnex } from '../helpers/knex';
import {
  createTokenSisp,
  ISSUED_TOKEN,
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
  sisp = await createTokenSisp({ security: { collectMetadata: true } });
  enrollment = await pendingEnrollment(sisp);
  events = recordEvents(sisp);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await sisp.destroy();
});

function post(body: Record<string, unknown>) {
  return sisp.handlers.handleTokenCallback(tokenCallbackRequest(body));
}

async function settleEveryOutcome(): Promise<string[]> {
  const duplicate = await pendingEnrollment(sisp, 'customer-1');
  const failed = await pendingEnrollment(sisp, 'customer-2');
  const unknown = { merchantRef: 'R99999999999999', merchantSession: 'S99999999999999' };
  const responses = [
    await post({ ...signedEnrollmentBody(enrollment), resultFingerPrint: 'forged' }),
    await post(signedEnrollmentBody(unknown)),
    await post(signedEnrollmentBody(enrollment, { messageType: 'C' })),
    await post(signedEnrollmentBody(enrollment, { limitDate: 'never' })),
    await post(signedEnrollmentBody(enrollment)),
    await post(signedEnrollmentBody(enrollment)),
    await post(signedEnrollmentBody(duplicate)),
    await post(signedErrorBody(failed)),
  ];

  return responses.map((response) => JSON.stringify(response));
}

describe('the issued token', () => {
  it('never appears in the HTTP responses', async () => {
    for (const response of await settleEveryOutcome()) {
      expect(response).not.toContain(ISSUED_TOKEN);
    }
  });

  it('never appears in an emitted event', async () => {
    await settleEveryOutcome();

    expect(events.map(({ name }) => name)).toEqual([
      'token:callback-rejected',
      'token:callback-rejected',
      'token:callback-rejected',
      'token:callback-rejected',
      'token:enrolled',
      'token:callback-rejected',
      'token:enrollment-failed',
      'token:enrollment-failed',
    ]);
    expect(JSON.stringify(events)).not.toContain(ISSUED_TOKEN);
  });

  it('never appears in a log line', async () => {
    const lines = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );

    await settleEveryOutcome();

    expect(JSON.stringify(lines.map((spy) => spy.mock.calls))).not.toContain(ISSUED_TOKEN);
  });

  it('never appears in a token summary', async () => {
    await settleEveryOutcome();

    expect(JSON.stringify(await sisp.tokens.find(enrollment.id))).not.toContain(ISSUED_TOKEN);
    expect(JSON.stringify(await sisp.tokens.listByOwner('customer-42'))).not.toContain(
      ISSUED_TOKEN,
    );
  });

  it('is stored sealed and opens back to the issued value', async () => {
    await settleEveryOutcome();

    const rows = await requireKnex(sisp)(sisp.config.tables.tokens).select('*');
    const active = await sisp.storage.tokens.findById(enrollment.id);

    expect(JSON.stringify(rows)).not.toContain(ISSUED_TOKEN);
    expect(JSON.stringify(active)).not.toContain(ISSUED_TOKEN);
    expect(active?.token?.startsWith('sisp.v2:')).toBe(true);
    expect(new TokenVault(sisp.storage.encryptionKeys()).open(active?.token ?? '')).toBe(
      ISSUED_TOKEN,
    );
  });

  it('keeps the token callback out of the request metadata', async () => {
    await settleEveryOutcome();

    const metadata = await requireKnex(sisp)(sisp.config.tables.requestMetadata).select('*');

    expect(sisp.config.security.collectMetadata).toBe(true);
    expect(metadata).toEqual([]);
  });

  it('stays out of the rejection event, which keeps fifteen characters per identifier', async () => {
    await post({
      messageType: 'C',
      token: ISSUED_TOKEN,
      merchantRespMerchantRef: 'R'.repeat(400),
      merchantRespMerchantSession: 'S'.repeat(400),
    });

    expect(events).toEqual([
      {
        name: 'token:callback-rejected',
        event: {
          reason: CallbackRejectionReasons.UnsupportedTokenCallback,
          merchantRef: 'R'.repeat(15),
          merchantSession: 'S'.repeat(15),
        },
      },
    ]);
  });
});
