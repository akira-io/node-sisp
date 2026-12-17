import type { CallbackPayload } from '../../domain/value-objects/callback-payload';
import { toThousandths } from '../../support/sisp-amount';
import { constantTimeEquals, sha512Base64 } from './hash';
import { javaLong } from './java-long';

export function tokenCancellationFingerprintInput(secret: string, p: CallbackPayload): string {
  return [
    secret,
    p.messageType.trim(),
    p.merchantRef.trim(),
    p.merchantSession.trim(),
    p.messageID.trim(),
    p.merchantResponse.trim(),
    javaLong(p.clearingPeriod),
    javaLong(String(p.transactionID)),
    p.amountProvided ? String(toThousandths(p.amount)) : '0',
    p.timeStamp,
  ].join('');
}

export function validateTokenCancellationFingerprint(secret: string, p: CallbackPayload): boolean {
  try {
    const expected = sha512Base64(tokenCancellationFingerprintInput(secret, p));

    return constantTimeEquals(expected, p.fingerprint);
  } catch {
    return false;
  }
}
