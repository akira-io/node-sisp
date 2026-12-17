import { vi } from 'vitest';
import type { StoredTokenPaymentInput } from '../../src/application/actions/pay-with-stored-token';
import type { Sisp } from '../../src/application/sisp';
import { callbackPayloadFrom } from '../../src/domain/value-objects/callback-payload';
import type { PaymentRequest } from '../../src/domain/value-objects/payment-request';
import { generateCallbackFingerprint } from '../../src/infrastructure/fingerprints/callback-fingerprint';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import type { HttpRequestInfo } from '../../src/infrastructure/http/request-info';
import { toThousandths } from '../../src/support/sisp-amount';
import { createTokenSisp, TOKEN_POS_AUT_CODE } from './token-enrollment-callback';

export interface PaymentSisp {
  sisp: Sisp;
  signed: () => number;
}

export async function createPaymentSisp(
  overrides: Record<string, unknown> = {},
): Promise<PaymentSisp> {
  let references = 0;
  const sisp = await createTokenSisp({
    generators: {
      merchantReference: () => `RTOKENPAY${String(++references).padStart(6, '0')}`,
      merchantSession: () => `STOKENPAY${String(references).padStart(6, '0')}`,
      timeStamp: () => '2026-12-17 12:00:00',
    },
    ...overrides,
  });

  return { sisp, signed: () => references };
}

export function freezeCapeVerdeClock(iso = '2026-12-17T12:00:00Z'): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

export function tokenPayment(
  tokenId: number,
  overrides: Partial<StoredTokenPaymentInput> = {},
): StoredTokenPaymentInput {
  return {
    tokenId,
    ownerReference: 'customer-42',
    amount: '25.50',
    items: [{ product_name: 'Assinatura', quantity: 1, unit_price: '25.50', total_price: '25.50' }],
    customer_email: 'cliente@example.cv',
    ...overrides,
  };
}

export function merchantRequest(ip = '203.0.113.9'): HttpRequestInfo {
  return {
    ip,
    method: 'POST',
    path: '/checkout/subscription',
    headers: { 'user-agent': 'vitest' },
    query: {},
    body: { plan: 'pro' },
  };
}

export function signedTokenPaymentCallback(request: PaymentRequest): HttpRequestInfo {
  const body = tokenPaymentCallbackBody(request);
  const fingerprint = generateCallbackFingerprint(
    computeToken(TOKEN_POS_AUT_CODE),
    callbackPayloadFrom(body),
  );

  return tokenPaymentCallbackRequest({ ...body, resultFingerPrint: fingerprint });
}

export function javaSignedTokenPaymentCallback(request: PaymentRequest): HttpRequestInfo {
  const body = { ...tokenPaymentCallbackBody(request), merchantRespTid: '0000042' };
  const fingerprint = sha512Base64(
    [
      computeToken(TOKEN_POS_AUT_CODE),
      'B',
      request.merchantRef,
      request.merchantSession,
      'MSG-TOKENPAY',
      'C',
      '1',
      '42',
      '',
      String(toThousandths(request.amount)),
      body.merchantRespTimeStamp,
    ].join(''),
  );

  return tokenPaymentCallbackRequest({ ...body, resultFingerPrint: fingerprint });
}

function tokenPaymentCallbackBody(request: PaymentRequest) {
  return {
    messageType: 'B',
    merchantRespCP: '01',
    merchantRespTid: 'TID-TOKENPAY',
    merchantRespMerchantRef: request.merchantRef,
    merchantRespMerchantSession: request.merchantSession,
    merchantRespPurchaseAmount: String(request.amount),
    merchantRespMessageID: 'MSG-TOKENPAY',
    merchantResp: 'C',
    merchantRespTimeStamp: '2026-12-17 12:00:05',
    posID: request.posID,
    currency: request.currency,
    transactionCode: request.transactionCode,
  };
}

function tokenPaymentCallbackRequest(body: Record<string, unknown>): HttpRequestInfo {
  return {
    ip: '10.0.0.1',
    method: 'POST',
    path: '/sisp/callback',
    headers: { 'user-agent': 'vitest' },
    query: {},
    body,
  };
}
