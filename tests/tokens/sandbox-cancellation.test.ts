import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { callbackPayloadFrom } from '../../src/domain/value-objects/callback-payload';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import { validateTokenCancellationFingerprint } from '../../src/infrastructure/fingerprints/token-cancellation-fingerprint';
import type { HttpResult } from '../../src/infrastructure/http/results';
import { activeToken } from '../helpers/token-cancellation-callback';
import {
  createTokenSisp,
  ISSUED_TOKEN,
  type RecordedEvent,
  recordEvents,
  TOKEN_POS_AUT_CODE,
  tokenCallbackRequest,
} from '../helpers/token-enrollment-callback';

let sisp: Sisp;
let events: RecordedEvent[];
let cancellationForm: Record<string, string>;
let rowId: number;

beforeEach(async () => {
  sisp = await createTokenSisp();
  rowId = await activeToken(sisp);
  const request = await sisp.tokens.cancel(rowId, 'customer-42');

  cancellationForm = Object.fromEntries(
    Object.entries(request).map(([name, value]) => [name, String(value)]),
  );
  events = recordEvents(sisp);
});

afterEach(async () => {
  await sisp.destroy();
});

function sandbox(body: Record<string, unknown>): Promise<HttpResult> {
  return sisp.handlers.handleSandbox({
    ip: '10.0.0.1',
    method: 'POST',
    path: '/sisp/sandbox',
    headers: {},
    query: {},
    body,
  });
}

function autoSubmit(result: HttpResult): { action: string; fields: Record<string, string> } {
  if (result.type !== 'html') {
    throw new Error(`Expected an HTML result, received ${result.type}.`);
  }

  const action = /<form action='([^']*)'/.exec(result.html)?.[1] ?? '';
  const fields = Object.fromEntries(
    [...result.html.matchAll(/<input type='hidden' name='([^']*)' value='([^']*)'>/g)].map(
      (match) => [match[1] ?? '', (match[2] ?? '').replaceAll('&amp;', '&')],
    ),
  );

  return { action, fields };
}

async function choose(status: string) {
  return autoSubmit(await sandbox({ ...cancellationForm, status }));
}

async function submitToTokenCallback(fields: Record<string, string>) {
  await sisp.handlers.handleTokenCallback(tokenCallbackRequest(fields));

  return sisp.storage.tokens.findById(rowId);
}

describe('the sandbox for a cancellation request', () => {
  it('posts an approved cancellation to the token callback and cancels the row', async () => {
    const { action, fields } = await choose('success');
    const row = await submitToTokenCallback(fields);

    expect(action).toBe('https://shop.test/sisp/tokens/callback');
    expect(fields).toMatchObject({
      messageType: 'C',
      merchantResp: '0',
      merchantRespPurchaseAmount: '0',
      merchantRespMerchantRef: cancellationForm.merchantRef,
      merchantRespMerchantSession: cancellationForm.merchantSession,
    });
    expect(row).toMatchObject({ status: TokenStatus.Cancelled, token: null });
    expect(events.map(({ name }) => name)).toEqual(['token:cancelled']);
  });

  it('signs the approved response with the cancellation fingerprint', async () => {
    const { fields } = await choose('success');

    expect(
      validateTokenCancellationFingerprint(
        computeToken(TOKEN_POS_AUT_CODE),
        callbackPayloadFrom(fields),
      ),
    ).toBe(true);
  });

  it('returns the row to active when the sandbox declines', async () => {
    const { action, fields } = await choose('failed');
    const row = await submitToTokenCallback(fields);

    expect(action).toBe('https://shop.test/sisp/tokens/callback');
    expect(fields.messageType).toBe('6');
    expect(row?.status).toBe(TokenStatus.Active);
    expect(events.map(({ name }) => name)).toEqual(['token:cancellation-failed']);
  });

  it('returns the row to active with user_cancelled when the sandbox cancels', async () => {
    const { action, fields } = await choose('cancelled');
    const row = await submitToTokenCallback(fields);

    expect(action).toBe('https://shop.test/sisp/tokens/callback');
    expect(fields.UserCancelled).toBe('true');
    expect(row?.status).toBe(TokenStatus.Active);
    expect(events[0]?.event).toMatchObject({ reason: CallbackRejectionReasons.UserCancelled });
  });

  it('leaves the row cancelling when the sandbox tampers with the fingerprint', async () => {
    const { fields } = await choose('tampered');
    const row = await submitToTokenCallback(fields);

    expect(fields.messageType).toBe('C');
    expect(row?.status).toBe(TokenStatus.Cancelling);
    expect(events.map(({ name }) => name)).toEqual(['token:callback-rejected']);
  });

  it('refuses the service-payment outcome for a cancellation request', async () => {
    const result = await sandbox({ ...cancellationForm, status: 'service-payment' });

    expect(result).toMatchObject({ type: 'json', status: 400 });
    expect((await sisp.storage.tokens.findById(rowId))?.status).toBe(TokenStatus.Cancelling);
    expect(events).toEqual([]);
  });

  it('keeps the token out of the chooser and of every outcome form', async () => {
    const pages = [
      await sandbox(cancellationForm),
      ...(await Promise.all(
        ['success', 'failed', 'cancelled', 'tampered'].map((status) =>
          sandbox({ ...cancellationForm, status }),
        ),
      )),
    ];

    for (const page of pages) {
      expect(JSON.stringify(page)).not.toContain(ISSUED_TOKEN);
    }
  });
});
