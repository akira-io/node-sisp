import type { TokenEnrollmentResponse } from '../../domain/value-objects/token-enrollment-response';
import { toThousandths } from '../../support/sisp-amount';
import { constantTimeEquals, sha512Base64 } from './hash';
import { javaLong } from './java-long';
import { panLastFour } from './pan-last-four';

export function tokenEnrollmentFingerprintInput(
  secret: string,
  response: TokenEnrollmentResponse,
): string {
  return [
    secret,
    response.messageType.trim(),
    response.merchantRef.trim(),
    response.merchantSession.trim(),
    response.messageID.trim(),
    response.merchantResponse.trim(),
    javaLong(response.clearingPeriod),
    javaLong(response.transactionID),
    response.timeStamp,
    response.token.trim(),
    response.tokenDescription.trim(),
    String(toThousandths(response.maxAmountAllowed)),
    response.maxNumberOfTransactions.trim(),
    response.limitDate.replaceAll('-', ''),
    panLastFour(response.pan),
  ].join('');
}

export function validateTokenEnrollmentFingerprint(
  secret: string,
  response: TokenEnrollmentResponse,
): boolean {
  try {
    const expected = sha512Base64(tokenEnrollmentFingerprintInput(secret, response));

    return constantTimeEquals(expected, response.fingerprint);
  } catch {
    return false;
  }
}
