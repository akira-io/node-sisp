import type { CallbackContext } from '../../application/pipelines/callback/callback-context';
import type { PaymentContext } from '../../application/pipelines/payment/payment-context';
import type { Pipe } from '../../application/pipelines/pipeline';
import type { TokenCallbackContext } from '../../application/pipelines/token-callback/token-callback-context';

export type PaymentPipe = Pipe<PaymentContext>;

export type CallbackPipe = Pipe<CallbackContext>;

export type TokenCallbackPipe = Pipe<TokenCallbackContext>;
