import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { tokenEnrollmentResponseFrom } from '../../src/domain/value-objects/token-enrollment-response';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import { validateTokenEnrollmentFingerprint } from '../../src/infrastructure/fingerprints/token-enrollment-fingerprint';
import type { HttpResult } from '../../src/infrastructure/http/results';
import {
  createTokenSisp,
  type RecordedEvent,
  recordEvents,
  TOKEN_POS_AUT_CODE,
  tokenCallbackRequest,
} from '../helpers/token-enrollment-callback';

let sisp: Sisp;
let events: RecordedEvent[];
let enrollmentForm: Record<string, string>;
let rowId: number;

beforeEach(async () => {
  sisp = await createTokenSisp();
  const request = await sisp.tokens.enroll({
    ownerReference: 'customer-42',
    minimumAmount: '1.00',
  });
  const row = await sisp.storage.tokens.findByEnrollmentRequest(
    request.merchantRef,
    request.merchantSession,
  );

  rowId = row?.id ?? 0;
  enrollmentForm = Object.fromEntries(
    Object.entries(request).map(([name, value]) => [name, String(value)]),
  );
  events = recordEvents(sisp);
});

afterEach(async () => {
  await sisp.destroy();
});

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
  const result = await sisp.handlers.handleSandbox({
    ip: '10.0.0.1',
    method: 'POST',
    path: '/sisp/sandbox',
    headers: {},
    query: {},
    body: { ...enrollmentForm, status },
  });

  return { ...autoSubmit(result), result };
}

async function submitToTokenCallback(fields: Record<string, string>) {
  await sisp.handlers.handleTokenCallback(tokenCallbackRequest(fields));

  return sisp.storage.tokens.findById(rowId);
}

describe('the sandbox for an enrollment request', () => {
  it('posts an approved enrollment to the token callback and activates the row', async () => {
    const { action, fields } = await choose('success');
    const row = await submitToTokenCallback(fields);

    expect(action).toBe('https://shop.test/sisp/tokens/callback');
    expect(fields.messageType).toBe('A');
    expect(fields.merchantResp).toBe('0');
    expect(fields.token).toMatch(/^\d{9}$/);
    expect(fields.maxNumberOfTransactions).toMatch(/^\d{2}$/);
    expect((fields.limitDate ?? '') > new Date().toISOString().slice(0, 10)).toBe(true);
    expect(row?.status).toBe(TokenStatus.Active);
    expect(events.map((recorded) => recorded.name)).toEqual(['token:enrolled']);
  });

  it('signs the approved response with the enrollment fingerprint', async () => {
    const { fields } = await choose('success');
    const response = tokenEnrollmentResponseFrom(fields);

    expect(
      response !== null &&
        validateTokenEnrollmentFingerprint(computeToken(TOKEN_POS_AUT_CODE), response),
    ).toBe(true);
  });

  it('keeps the issued token out of the events', async () => {
    const { fields } = await choose('success');
    await submitToTokenCallback(fields);

    expect(JSON.stringify(events)).not.toContain(fields.token ?? 'missing');
  });

  it('fails the row when the sandbox declines', async () => {
    const { action, fields } = await choose('failed');
    const row = await submitToTokenCallback(fields);

    expect(action).toBe('https://shop.test/sisp/tokens/callback');
    expect(fields.messageType).toBe('6');
    expect(row?.status).toBe(TokenStatus.Failed);
    expect(events.map((recorded) => recorded.name)).toEqual(['token:enrollment-failed']);
  });

  it('fails the row with user_cancelled when the sandbox cancels', async () => {
    const { action, fields } = await choose('cancelled');
    const row = await submitToTokenCallback(fields);

    expect(action).toBe('https://shop.test/sisp/tokens/callback');
    expect(fields.UserCancelled).toBe('true');
    expect(row?.status).toBe(TokenStatus.Failed);
    expect(events[0]?.event).toMatchObject({ reason: CallbackRejectionReasons.UserCancelled });
  });

  it('leaves the row pending when the sandbox tampers with the fingerprint', async () => {
    const { fields } = await choose('tampered');
    const row = await submitToTokenCallback(fields);

    expect(fields.messageType).toBe('A');
    expect(row?.status).toBe(TokenStatus.Pending);
    expect(events.map((recorded) => recorded.name)).toEqual(['token:callback-rejected']);
  });

  it('refuses the service-payment outcome for an enrollment request', async () => {
    const result = await sisp.handlers.handleSandbox({
      ip: '10.0.0.1',
      method: 'POST',
      path: '/sisp/sandbox',
      headers: {},
      query: {},
      body: { ...enrollmentForm, status: 'service-payment' },
    });

    expect(result).toMatchObject({ type: 'json', status: 400 });
    expect((await sisp.storage.tokens.findById(rowId))?.status).toBe(TokenStatus.Pending);
    expect(events).toEqual([]);
  });

  it('still sends a purchase request to the payment callback', async () => {
    const { action, fields } = await (async () => {
      const result = await sisp.handlers.handleSandbox({
        ip: '10.0.0.1',
        method: 'POST',
        path: '/sisp/sandbox',
        headers: {},
        query: {},
        body: { ...enrollmentForm, transactionCode: '1', status: 'success' },
      });

      return autoSubmit(result);
    })();

    expect(action).toBe('https://shop.test/sisp/callback');
    expect(fields.messageType).toBe('8');
  });
});
