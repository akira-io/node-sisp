import type { TokenCallbackPipe } from '../../../../core/contracts/pipes';
import {
  type CallbackRejectionReason,
  CallbackRejectionReasons,
} from '../../../../domain/enums/callback-rejection-reason';
import { MerchantResponse } from '../../../../domain/enums/merchant-response';
import type { CallbackPayload } from '../../../../domain/value-objects/callback-payload';
import {
  isGatewayTimestamp,
  type TokenEnrollmentResponse,
} from '../../../../domain/value-objects/token-enrollment-response';
import type { TokenCallback, TokenCallbackContext } from '../token-callback-context';

const MESSAGE_ID_MAX_LENGTH = 20;
const DESCRIPTION_MAX_LENGTH = 100;

export class EnsureTokenCallbackWithinProtocol implements TokenCallbackPipe {
  async handle(context: TokenCallbackContext, next: () => Promise<void>): Promise<void> {
    const reason = protocolViolation(context.requireCallback());

    if (reason !== null) {
      context.fail(reason);

      return;
    }

    await next();
  }
}

function protocolViolation(callback: TokenCallback): CallbackRejectionReason | null {
  switch (callback.kind) {
    case 'error':
      return callback.payload.messageID.trim().length > MESSAGE_ID_MAX_LENGTH
        ? CallbackRejectionReasons.MalformedTokenCallback
        : null;
    case 'cancellation':
      return cancellationViolation(callback.payload);
    case 'enrollment':
      return enrollmentViolation(callback.response);
  }
}

function cancellationViolation(payload: CallbackPayload): CallbackRejectionReason | null {
  if (payload.merchantResponse.trim() !== MerchantResponse.TokenApproved) {
    return CallbackRejectionReasons.UnexpectedMerchantResponse;
  }

  if (
    payload.messageID.trim().length > MESSAGE_ID_MAX_LENGTH ||
    !isGatewayTimestamp(payload.timeStamp)
  ) {
    return CallbackRejectionReasons.MalformedTokenCallback;
  }

  return null;
}

function enrollmentViolation(response: TokenEnrollmentResponse): CallbackRejectionReason | null {
  if (response.merchantResponse.trim() !== MerchantResponse.TokenApproved) {
    return CallbackRejectionReasons.UnexpectedMerchantResponse;
  }

  if (
    response.messageID.trim().length > MESSAGE_ID_MAX_LENGTH ||
    response.tokenDescription.trim().length > DESCRIPTION_MAX_LENGTH
  ) {
    return CallbackRejectionReasons.MalformedTokenCallback;
  }

  return null;
}
