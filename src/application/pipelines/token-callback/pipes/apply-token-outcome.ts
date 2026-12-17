import type { TokenCallbackPipe } from '../../../../core/contracts/pipes';
import type { SispStorage, TokenRepository } from '../../../../core/contracts/storage';
import { CallbackRejectionReasons } from '../../../../domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../../../domain/enums/token-status';
import type { TokenRecord } from '../../../../domain/records';
import type { TokenEnrollmentResponse } from '../../../../domain/value-objects/token-enrollment-response';
import { panLastFour } from '../../../../infrastructure/fingerprints/pan-last-four';
import { nowIso } from '../../../../infrastructure/storage/knex/records';
import { isUniqueConstraintError } from '../../../../support/database-errors';
import { toThousandths } from '../../../../support/sisp-amount';
import { failedTokenChanges } from '../../../tokens/failed-token-changes';
import type { TokenVault } from '../../../tokens/token-vault';
import type { TokenCallbackContext } from '../token-callback-context';
import {
  GATEWAY_ERROR_REASON,
  holdsRequestPair,
  rejectedToken,
  settledToken,
  settleTokenCancellation,
  type TokenSettlement,
} from '../token-cancellation-settlement';

export class ApplyTokenOutcome implements TokenCallbackPipe {
  constructor(
    private readonly storage: SispStorage,
    private readonly tokenVault: () => TokenVault,
  ) {}

  async handle(context: TokenCallbackContext, next: () => Promise<void>): Promise<void> {
    const settlement = await this.settle(context);

    if (settlement.kind === 'rejected') {
      context.fail(settlement.reason);

      return;
    }

    context.outcome = settlement.outcome;

    await next();
  }

  private async settle(context: TokenCallbackContext): Promise<TokenSettlement> {
    try {
      return await this.storage.transaction((tx) => this.settleLocked(tx.tokens, context, false));
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      return this.storage.transaction((tx) => this.settleLocked(tx.tokens, context, true));
    }
  }

  private async settleLocked(
    tokens: TokenRepository,
    context: TokenCallbackContext,
    hashAlreadyTaken: boolean,
  ): Promise<TokenSettlement> {
    const locked = await tokens.lockById(context.requireRecord().id);

    if (locked === null) {
      return rejectedToken(CallbackRejectionReasons.UnknownTokenRequest);
    }

    if (
      !holdsRequestPair(
        locked,
        context.requireRequest(),
        context.merchantRef,
        context.merchantSession,
      )
    ) {
      return rejectedToken(CallbackRejectionReasons.Replayed);
    }

    const callback = context.requireCallback();

    if (context.requireRequest() === 'cancellation') {
      return settleTokenCancellation(tokens, locked, callback, context.requireVerifiedPosId());
    }

    if (locked.status !== TokenStatus.Pending) {
      return rejectedToken(CallbackRejectionReasons.Replayed);
    }

    if (locked.pos_id !== context.requireVerifiedPosId()) {
      return rejectedToken(CallbackRejectionReasons.DetailsMismatch);
    }

    if (callback.kind === 'cancellation') {
      return rejectedToken(CallbackRejectionReasons.DetailsMismatch);
    }

    if (callback.kind === 'error') {
      const failed = await tokens.update(
        locked.id,
        failedTokenChanges(callback.payload.messageID.trim()),
      );

      return settledToken(
        failed,
        'enrollment',
        callback.payload.errorCode.trim() || GATEWAY_ERROR_REASON,
      );
    }

    return this.activate(tokens, locked, callback.response, hashAlreadyTaken);
  }

  private async activate(
    tokens: TokenRepository,
    locked: TokenRecord,
    response: TokenEnrollmentResponse,
    hashAlreadyTaken: boolean,
  ): Promise<TokenSettlement> {
    const vault = this.tokenVault();

    if (
      hashAlreadyTaken ||
      (await tokens.findActiveByHash(locked.pos_id, vault.lookupHashes(response.token))) !== null
    ) {
      const failed = await tokens.update(locked.id, failedTokenChanges(response.messageID.trim()));

      return settledToken(failed, 'enrollment', CallbackRejectionReasons.TokenAlreadyEnrolled);
    }

    const sealed = vault.seal(response.token);
    const description = response.tokenDescription.trim();
    const activated = await tokens.update(locked.id, {
      status: TokenStatus.Active,
      token: sealed.ciphertext,
      token_hash: sealed.hash,
      description: description === '' ? null : description,
      pan_last4: panLastFour(response.pan),
      max_transactions: Number(response.maxNumberOfTransactions.trim()),
      max_amount_cents: Math.floor(toThousandths(response.maxAmountAllowed.trim()) / 10),
      limit_date: response.limitDate,
      enrollment_message_id: response.messageID.trim(),
      activated_at: nowIso(),
    });

    return settledToken(activated, 'enrollment', null);
  }
}
