import type { TokenCallbackPipe } from '../../../../core/contracts/pipes';
import { CallbackRejectionReasons } from '../../../../domain/enums/callback-rejection-reason';
import { MessageType } from '../../../../domain/enums/message-type';
import { callbackPayloadFrom } from '../../../../domain/value-objects/callback-payload';
import { tokenEnrollmentResponseFrom } from '../../../../domain/value-objects/token-enrollment-response';
import type { TokenCallbackContext } from '../token-callback-context';

export class ParseTokenCallback implements TokenCallbackPipe {
  async handle(context: TokenCallbackContext, next: () => Promise<void>): Promise<void> {
    const messageType = context.body.messageType;

    if (messageType === MessageType.Error) {
      context.callback = { kind: 'error', payload: callbackPayloadFrom(context.body) };

      await next();

      return;
    }

    if (messageType === MessageType.TokenCancel) {
      context.callback = { kind: 'cancellation', payload: callbackPayloadFrom(context.body) };

      await next();

      return;
    }

    if (messageType !== MessageType.EnrollmentRequest) {
      context.fail(CallbackRejectionReasons.UnsupportedTokenCallback);

      return;
    }

    const response = tokenEnrollmentResponseFrom(context.body);

    if (response === null) {
      context.fail(CallbackRejectionReasons.MalformedTokenCallback);

      return;
    }

    context.callback = { kind: 'enrollment', response };

    await next();
  }
}
