import type { CallbackRejectionReason } from '../../../domain/enums/callback-rejection-reason';
import type { TokenRecord } from '../../../domain/records';
import type { CallbackPayload } from '../../../domain/value-objects/callback-payload';
import type { TokenEnrollmentResponse } from '../../../domain/value-objects/token-enrollment-response';

export type TokenCallback =
  | { readonly kind: 'enrollment'; readonly response: TokenEnrollmentResponse }
  | { readonly kind: 'cancellation'; readonly payload: CallbackPayload }
  | { readonly kind: 'error'; readonly payload: CallbackPayload };

export type TokenRequestKind = 'enrollment' | 'cancellation';

export interface TokenOutcome {
  readonly record: TokenRecord;
  readonly request: TokenRequestKind;
  readonly reason: string | null;
}

export class TokenCallbackContext {
  readonly #body: Record<string, unknown>;

  callback: TokenCallback | null = null;

  verifiedPosId: string | null = null;

  record: TokenRecord | null = null;

  request: TokenRequestKind | null = null;

  outcome: TokenOutcome | null = null;

  failureReason: CallbackRejectionReason | null = null;

  constructor(body: Record<string, unknown>) {
    this.#body = body;
  }

  get body(): Record<string, unknown> {
    return this.#body;
  }

  get merchantRef(): string {
    return this.identifier('merchantRef', 'merchantRespMerchantRef');
  }

  get merchantSession(): string {
    return this.identifier('merchantSession', 'merchantRespMerchantSession');
  }

  requireCallback(): TokenCallback {
    if (this.callback === null) {
      throw new Error('The token callback has not been parsed yet.');
    }

    return this.callback;
  }

  requireVerifiedPosId(): string {
    if (this.verifiedPosId === null) {
      throw new Error('The token callback fingerprint has not been verified yet.');
    }

    return this.verifiedPosId;
  }

  requireRecord(): TokenRecord {
    if (this.record === null) {
      throw new Error('The token request has not been resolved yet.');
    }

    return this.record;
  }

  requireRequest(): TokenRequestKind {
    if (this.request === null) {
      throw new Error('The token request has not been resolved yet.');
    }

    return this.request;
  }

  fail(reason: CallbackRejectionReason): this {
    this.failureReason = reason;

    return this;
  }

  failed(): boolean {
    return this.failureReason !== null;
  }

  private identifier(field: 'merchantRef' | 'merchantSession', bodyField: string): string {
    if (this.callback !== null) {
      const parsed =
        this.callback.kind === 'enrollment' ? this.callback.response : this.callback.payload;

      return parsed[field].trim();
    }

    const value = this.#body[bodyField];

    return typeof value === 'string' ? value.trim() : '';
  }
}
