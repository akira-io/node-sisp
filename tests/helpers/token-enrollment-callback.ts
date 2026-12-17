import { createSisp } from '../../src/application/create-sisp';
import type { SispEventMap, SispEventName } from '../../src/application/events';
import type { Sisp } from '../../src/application/sisp';
import { callbackPayloadFrom } from '../../src/domain/value-objects/callback-payload';
import { generateCallbackFingerprint } from '../../src/infrastructure/fingerprints/callback-fingerprint';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';
import { javaLong } from '../../src/infrastructure/fingerprints/java-long';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import type { HttpRequestInfo } from '../../src/infrastructure/http/request-info';
import { toThousandths } from '../../src/support/sisp-amount';

export const TOKEN_POS_ID = '90051';
export const TOKEN_POS_AUT_CODE = 'TEST_POS_AUT_CODE';
export const ISSUED_TOKEN = '987650001';

export const EVENT_NAMES: readonly SispEventName[] = [
  'payment:completed',
  'payment:failed',
  'payment:pending',
  'callback:verified',
  'callback:rejected',
  'transaction:cancelled',
  'transaction:refund-prepared',
  'transaction:refunded',
  'transaction:reconciled',
  'token:enrolled',
  'token:enrollment-failed',
  'token:cancelled',
  'token:cancellation-failed',
  'token:callback-rejected',
];

export interface RecordedEvent {
  name: SispEventName;
  event: SispEventMap[SispEventName];
}

export interface PendingEnrollment {
  merchantRef: string;
  merchantSession: string;
  id: number;
}

export function createTokenSisp(overrides: Record<string, unknown> = {}): Promise<Sisp> {
  return createSisp({
    posId: TOKEN_POS_ID,
    posAutCode: TOKEN_POS_AUT_CODE,
    sandbox: true,
    appKey: 'token-callback-app-key',
    baseUrl: 'https://shop.test',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    ...overrides,
  });
}

export function recordEvents(sisp: Sisp): RecordedEvent[] {
  const recorded: RecordedEvent[] = [];

  for (const name of EVENT_NAMES) {
    sisp.on(name, (event) => recorded.push({ name, event }));
  }

  return recorded;
}

export async function pendingEnrollment(
  sisp: Sisp,
  ownerReference = 'customer-42',
): Promise<PendingEnrollment> {
  const request = await sisp.tokens.enroll({ ownerReference, minimumAmount: '1.00' });
  const row = await sisp.storage.tokens.findByEnrollmentRequest(
    request.merchantRef,
    request.merchantSession,
  );

  if (row === null) {
    throw new Error('The enrollment request left no pending row.');
  }

  return { merchantRef: request.merchantRef, merchantSession: request.merchantSession, id: row.id };
}

export function enrollmentFingerprint(secret: string, body: Record<string, unknown>): string {
  const field = (name: string) => String(body[name] ?? '');

  return sha512Base64(
    [
      secret,
      field('messageType').trim(),
      field('merchantRespMerchantRef').trim(),
      field('merchantRespMerchantSession').trim(),
      field('merchantRespMessageID').trim(),
      field('merchantResp').trim(),
      javaLong(field('merchantRespCP')),
      javaLong(field('merchantRespTid')),
      field('merchantRespTimeStamp'),
      field('token').trim(),
      field('tokenDescription').trim(),
      signedAmount(field('maxAmountAllowed')),
      field('maxNumberOfTransactions').trim(),
      field('limitDate').replaceAll('-', ''),
      field('merchantRespPan').slice(-4),
    ].join(''),
  );
}

function signedAmount(amount: string): string {
  try {
    return String(toThousandths(amount));
  } catch {
    return amount;
  }
}

export function signedEnrollmentBody(
  enrollment: Pick<PendingEnrollment, 'merchantRef' | 'merchantSession'>,
  overrides: Record<string, unknown> = {},
  secret = computeToken(TOKEN_POS_AUT_CODE),
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    messageType: 'A',
    merchantRespMerchantRef: enrollment.merchantRef,
    merchantRespMerchantSession: enrollment.merchantSession,
    merchantRespMessageID: 'MSG000777',
    merchantResp: '0',
    merchantRespCP: '20261217',
    merchantRespTid: '0000555',
    merchantRespTimeStamp: '2026-12-17 10:00:05',
    merchantRespPan: '************4321',
    token: ISSUED_TOKEN,
    tokenDescription: 'Synthetic card',
    maxAmountAllowed: '1500.5',
    maxNumberOfTransactions: '12',
    limitDate: '2027-03-31',
    ...overrides,
  };

  return { ...body, resultFingerPrint: enrollmentFingerprint(secret, body) };
}

export function signedErrorBody(
  enrollment: Pick<PendingEnrollment, 'merchantRef' | 'merchantSession'>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    messageType: '6',
    merchantRespMerchantRef: enrollment.merchantRef,
    merchantRespMerchantSession: enrollment.merchantSession,
    merchantRespMessageID: 'MSG000778',
    merchantRespErrorCode: 'E42',
    merchantRespErrorDetail: 'Synthetic detail',
    merchantRespErrorDescription: 'Synthetic description',
    merchantRespAdditionalErrorMessage: '',
    merchantRespTimeStamp: '2026-12-17 10:00:05',
    ...overrides,
  };
  const fingerprint = generateCallbackFingerprint(
    computeToken(TOKEN_POS_AUT_CODE),
    callbackPayloadFrom(body),
  );

  return { ...body, resultFingerPrint: fingerprint };
}

export function tokenCallbackRequest(
  body: Record<string, unknown>,
  method = 'POST',
): HttpRequestInfo {
  return {
    ip: '10.0.0.1',
    method,
    path: '/sisp/tokens/callback',
    headers: { 'user-agent': 'vitest' },
    query: {},
    body,
  };
}
