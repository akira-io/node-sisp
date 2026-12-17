import { MerchantResponse } from '../domain/enums/merchant-response';
import { MessageType } from '../domain/enums/message-type';
import { callbackPayloadFrom } from '../domain/value-objects/callback-payload';
import { sha512Base64 } from '../infrastructure/fingerprints/hash';
import { tokenCancellationFingerprintInput } from '../infrastructure/fingerprints/token-cancellation-fingerprint';
import { randomDigits, type SandboxEnrollmentIdentifiers } from './sandbox-token-enrollment';

export function sandboxCancellationFields(
  identifiers: SandboxEnrollmentIdentifiers,
  secret: string,
): Record<string, string> {
  const fields: Record<string, string> = {
    messageType: MessageType.TokenCancel,
    merchantRespMerchantRef: identifiers.merchantRef,
    merchantRespMerchantSession: identifiers.merchantSession,
    merchantRespMessageID: `MSG${randomDigits(8)}`,
    merchantResp: MerchantResponse.TokenApproved,
    merchantRespCP: '01',
    merchantRespTid: randomDigits(7),
    merchantRespPurchaseAmount: '0',
    merchantRespTimeStamp: identifiers.timeStamp,
  };

  return {
    ...fields,
    resultFingerPrint: sha512Base64(
      tokenCancellationFingerprintInput(secret, callbackPayloadFrom(fields)),
    ),
  };
}
