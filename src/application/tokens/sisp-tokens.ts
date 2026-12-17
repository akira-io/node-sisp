import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import type { TokenRepository } from '../../core/contracts/storage';
import type { ListTokensOptions } from '../../domain/storage-types';
import { tokenListWindow } from '../../domain/token-list-window';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import { type TokenSummary, tokenSummaryFrom } from '../../domain/value-objects/token-summary';
import type {
  PayWithStoredTokenAction,
  StoredTokenPayment,
  StoredTokenPaymentInput,
} from '../actions/pay-with-stored-token';
import type { RequestTokenCancellationAction } from '../actions/request-token-cancellation';
import type {
  RequestTokenEnrollmentAction,
  TokenEnrollmentInput,
} from '../actions/request-token-enrollment';

export class SispTokens {
  constructor(
    private readonly requestEnrollment: RequestTokenEnrollmentAction,
    private readonly requestCancellation: RequestTokenCancellationAction,
    private readonly payWithStoredToken: PayWithStoredTokenAction,
    private readonly tokens: TokenRepository,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly assertDefaultCredentials: () => void = () => {},
  ) {}

  async enroll(input: TokenEnrollmentInput): Promise<PaymentRequest> {
    this.assertDefaultCredentials();

    return this.requestEnrollment.handle(input);
  }

  async cancel(tokenId: number, ownerReference: string): Promise<PaymentRequest> {
    this.assertDefaultCredentials();

    return this.requestCancellation.handle(tokenId, ownerReference);
  }

  async pay(input: StoredTokenPaymentInput): Promise<StoredTokenPayment> {
    this.assertDefaultCredentials();

    return this.payWithStoredToken.handle(input);
  }

  async find(id: number): Promise<TokenSummary | null> {
    const record = await this.tokens.findById(id);

    if (record === null || record.pos_id !== this.credentialsResolver.resolve().posId) {
      return null;
    }

    return tokenSummaryFrom(record);
  }

  async listByOwner(ownerReference: string, options?: ListTokensOptions): Promise<TokenSummary[]> {
    const records = await this.tokens.listByOwner(
      this.credentialsResolver.resolve().posId,
      ownerReference.trim(),
      tokenListWindow(options),
    );

    return records.map(tokenSummaryFrom);
  }
}
