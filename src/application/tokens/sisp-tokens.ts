import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import type { TokenRepository } from '../../core/contracts/storage';
import type { ListTokensOptions } from '../../domain/storage-types';
import { tokenListWindow } from '../../domain/token-list-window';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import { type TokenSummary, tokenSummaryFrom } from '../../domain/value-objects/token-summary';
import type {
  RequestTokenEnrollmentAction,
  TokenEnrollmentInput,
} from '../actions/request-token-enrollment';

export class SispTokens {
  constructor(
    private readonly requestEnrollment: RequestTokenEnrollmentAction,
    private readonly tokens: TokenRepository,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly assertCanEnroll: () => void = () => {},
  ) {}

  async enroll(input: TokenEnrollmentInput): Promise<PaymentRequest> {
    this.assertCanEnroll();

    return this.requestEnrollment.handle(input);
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
