import { isErrorMessageType, MessageType } from '../../domain/enums/message-type';
import type { CallbackPayload } from '../../domain/value-objects/callback-payload';
import { toThousandths } from '../../support/sisp-amount';
import { constantTimeEquals, sha512Base64 } from './hash';
import { javaLong } from './java-long';

export function generateCallbackFingerprint(token: string, payload: CallbackPayload): string {
  const fields = isErrorMessageType(payload.messageType)
    ? errorFields(token, payload)
    : successFields(token, payload);

  return sha512Base64(fields.join(''));
}

export function validateCallbackFingerprint(token: string, payload: CallbackPayload): boolean {
  return verifiedCallbackPayload(token, payload) !== null;
}

export function verifiedCallbackPayload(
  token: string,
  payload: CallbackPayload,
): CallbackPayload | null {
  const current = matchesFingerprint(
    () => generateCallbackFingerprint(token, payload),
    payload.fingerprint,
  );
  const java =
    payload.messageType === MessageType.TokenPayment &&
    matchesFingerprint(
      () => sha512Base64(tokenPaymentFields(token, payload).join('')),
      payload.fingerprint,
    );

  if (current) {
    return payload;
  }

  return java && payload.amountProvided ? withoutFieldsJavaLeavesUnsigned(payload) : null;
}

function withoutFieldsJavaLeavesUnsigned(payload: CallbackPayload): CallbackPayload {
  return Object.freeze({
    ...payload,
    pan: '',
    additionalErrorMessage: '',
    errorCode: '',
    errorDetail: '',
    errorDescription: '',
  });
}

function matchesFingerprint(candidate: () => string, fingerprint: string): boolean {
  let expected: string;

  try {
    expected = candidate();
  } catch {
    return false;
  }

  return constantTimeEquals(expected, fingerprint);
}

function successFields(token: string, payload: CallbackPayload): string[] {
  return [
    token,
    payload.messageType,
    payload.clearingPeriod,
    String(payload.transactionID),
    payload.merchantRef,
    payload.merchantSession,
    String(toThousandths(payload.amount)),
    payload.messageID,
    payload.pan,
    payload.merchantResponse,
    payload.timeStamp,
    payload.reference,
    payload.entityCode,
    payload.clientReceipt,
    payload.additionalErrorMessage,
    payload.reloadCode,
  ];
}

function tokenPaymentFields(token: string, payload: CallbackPayload): string[] {
  const approvalCode = '';

  return [
    token,
    payload.messageType.trim(),
    payload.merchantRef.trim(),
    payload.merchantSession.trim(),
    payload.messageID.trim(),
    payload.merchantResponse.trim(),
    javaLong(payload.clearingPeriod),
    javaLong(String(payload.transactionID)),
    approvalCode,
    String(toThousandths(payload.amount)),
    payload.timeStamp,
    payload.clientReceipt.trim(),
    payload.reloadCode.trim(),
    payload.reference.trim(),
    payload.entityCode.trim(),
  ];
}

function errorFields(token: string, payload: CallbackPayload): string[] {
  return [
    token,
    payload.messageType,
    payload.messageID,
    payload.errorCode,
    payload.errorDetail,
    payload.errorDescription,
    payload.merchantRef,
    payload.merchantSession,
    payload.additionalErrorMessage,
    payload.timeStamp,
  ];
}
