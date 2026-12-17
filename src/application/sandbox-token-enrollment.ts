import { MerchantResponse } from '../domain/enums/merchant-response';
import { MessageType } from '../domain/enums/message-type';
import { tokenEnrollmentResponseFrom } from '../domain/value-objects/token-enrollment-response';
import { sha512Base64 } from '../infrastructure/fingerprints/hash';
import { tokenEnrollmentFingerprintInput } from '../infrastructure/fingerprints/token-enrollment-fingerprint';
import { randomCharacters } from '../support/generators';

export interface SandboxEnrollmentIdentifiers {
  merchantRef: string;
  merchantSession: string;
  timeStamp: string;
}

const SANDBOX_MAX_AMOUNT_ALLOWED = '1000.000';
const SANDBOX_MAX_NUMBER_OF_TRANSACTIONS = '12';
const SANDBOX_TOKEN_DESCRIPTION = 'Sandbox card';
const SANDBOX_PAN = '************1234';
const DIGITS = '0123456789';

export function sandboxEnrollmentFields(
  identifiers: SandboxEnrollmentIdentifiers,
  secret: string,
): Record<string, string> {
  const fields: Record<string, string> = {
    messageType: MessageType.EnrollmentRequest,
    merchantRespMerchantRef: identifiers.merchantRef,
    merchantRespMerchantSession: identifiers.merchantSession,
    merchantRespMessageID: `MSG${randomDigits(8)}`,
    merchantResp: MerchantResponse.TokenApproved,
    merchantRespCP: '01',
    merchantRespTid: randomDigits(7),
    merchantRespTimeStamp: identifiers.timeStamp,
    merchantRespPan: SANDBOX_PAN,
    token: randomDigits(9),
    tokenDescription: SANDBOX_TOKEN_DESCRIPTION,
    maxAmountAllowed: SANDBOX_MAX_AMOUNT_ALLOWED,
    maxNumberOfTransactions: SANDBOX_MAX_NUMBER_OF_TRANSACTIONS,
    limitDate: oneYearFromNow(),
  };

  const response = tokenEnrollmentResponseFrom(fields);

  if (response === null) {
    throw new Error('The sandbox built an enrollment response outside the protocol.');
  }

  return {
    ...fields,
    resultFingerPrint: sha512Base64(tokenEnrollmentFingerprintInput(secret, response)),
  };
}

function oneYearFromNow(): string {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() + 1);

  return date.toISOString().slice(0, 10);
}

export function randomDigits(length: number): string {
  return randomCharacters(DIGITS, length);
}
