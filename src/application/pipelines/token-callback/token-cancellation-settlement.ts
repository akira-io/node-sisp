import type { TokenRepository } from '../../../core/contracts/storage';
import {
  type CallbackRejectionReason,
  CallbackRejectionReasons,
} from '../../../domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../../domain/enums/token-status';
import type { TokenRecord } from '../../../domain/records';
import { nowIso } from '../../../infrastructure/storage/knex/records';
import type {
  CancellationRequestCallback,
  TokenOutcome,
  TokenRequestKind,
} from './token-callback-context';

export const GATEWAY_ERROR_REASON = 'gateway_error';

export type TokenSettlement =
  | { kind: 'settled'; outcome: TokenOutcome }
  | { kind: 'rejected'; reason: CallbackRejectionReason };

export function settledToken(
  record: TokenRecord,
  request: TokenRequestKind,
  reason: string | null,
): TokenSettlement {
  return { kind: 'settled', outcome: { record, request, reason } };
}

export function rejectedToken(reason: CallbackRejectionReason): TokenSettlement {
  return { kind: 'rejected', reason };
}

export async function settleTokenCancellation(
  tokens: TokenRepository,
  locked: TokenRecord,
  callback: CancellationRequestCallback,
  verifiedPosId: string,
): Promise<TokenSettlement> {
  if (!acceptsCancellationResponse(locked.status, callback)) {
    return rejectedToken(CallbackRejectionReasons.Replayed);
  }

  if (locked.pos_id !== verifiedPosId) {
    return rejectedToken(CallbackRejectionReasons.DetailsMismatch);
  }

  const messageId = callback.payload.messageID.trim();

  if (callback.kind === 'error') {
    const restored = await tokens.update(locked.id, {
      status: TokenStatus.Active,
      cancellation_message_id: messageId,
    });

    return settledToken(
      restored,
      'cancellation',
      callback.payload.errorCode.trim() || GATEWAY_ERROR_REASON,
    );
  }

  const cancelled = await tokens.update(locked.id, {
    status: TokenStatus.Cancelled,
    token: null,
    token_hash: null,
    cancellation_message_id: messageId,
    cancelled_at: nowIso(),
  });

  return settledToken(cancelled, 'cancellation', null);
}

function acceptsCancellationResponse(
  status: TokenStatus,
  callback: CancellationRequestCallback,
): boolean {
  return (
    status === TokenStatus.Cancelling ||
    (status === TokenStatus.Active && callback.kind === 'cancellation')
  );
}

export function holdsRequestPair(
  locked: TokenRecord,
  request: TokenRequestKind,
  merchantRef: string,
  merchantSession: string,
): boolean {
  return request === 'enrollment'
    ? locked.enrollment_merchant_ref === merchantRef &&
        locked.enrollment_merchant_session === merchantSession
    : locked.cancellation_merchant_ref === merchantRef &&
        locked.cancellation_merchant_session === merchantSession;
}
