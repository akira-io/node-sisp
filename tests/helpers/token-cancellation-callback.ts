import type { Sisp } from '../../src/application/sisp';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';
import { javaLong } from '../../src/infrastructure/fingerprints/java-long';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import { toThousandths } from '../../src/support/sisp-amount';
import {
  ISSUED_TOKEN,
  pendingEnrollment,
  signedEnrollmentBody,
  TOKEN_POS_AUT_CODE,
  tokenCallbackRequest,
} from './token-enrollment-callback';

export interface CancellingToken {
  id: number;
  merchantRef: string;
  merchantSession: string;
}

export async function activeToken(
  sisp: Sisp,
  ownerReference = 'customer-42',
  token = ISSUED_TOKEN,
): Promise<number> {
  const enrollment = await pendingEnrollment(sisp, ownerReference);

  await sisp.handlers.handleTokenCallback(
    tokenCallbackRequest(signedEnrollmentBody(enrollment, { token })),
  );

  return enrollment.id;
}

export async function cancellingToken(
  sisp: Sisp,
  ownerReference = 'customer-42',
  token = ISSUED_TOKEN,
): Promise<CancellingToken> {
  const id = await activeToken(sisp, ownerReference, token);
  const request = await sisp.tokens.cancel(id, ownerReference);

  return { id, merchantRef: request.merchantRef, merchantSession: request.merchantSession };
}

export function cancellationFingerprint(secret: string, body: Record<string, unknown>): string {
  const field = (name: string) => String(body[name] ?? '');
  const amount =
    'merchantRespPurchaseAmount' in body ? toThousandths(field('merchantRespPurchaseAmount')) : 0;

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
      String(amount),
      field('merchantRespTimeStamp'),
    ].join(''),
  );
}

export function signedCancellationBody(
  cancellation: Pick<CancellingToken, 'merchantRef' | 'merchantSession'>,
  overrides: Record<string, unknown> = {},
  secret = computeToken(TOKEN_POS_AUT_CODE),
): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    messageType: 'C',
    merchantRespMerchantRef: cancellation.merchantRef,
    merchantRespMerchantSession: cancellation.merchantSession,
    merchantRespMessageID: 'MSG000901',
    merchantResp: '0',
    merchantRespCP: '20261217',
    merchantRespTid: '0000556',
    merchantRespPurchaseAmount: '0',
    merchantRespTimeStamp: '2026-12-17 11:00:05',
    ...overrides,
  };
  const body = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  );

  return { ...body, resultFingerPrint: cancellationFingerprint(secret, body) };
}
