import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import type { TokenRepository } from '../../core/contracts/storage';
import { TokenStatus } from '../../domain/enums/token-status';
import { TransactionCode } from '../../domain/enums/transaction-code';
import { InvalidTokenEnrollmentError } from '../../domain/errors/exceptions';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import { TOKEN_OWNER_REFERENCE_MAX_LENGTH } from '../../domain/value-objects/token-summary';
import { parseDecimalAmount } from '../../infrastructure/http/validate-payment-input';
import { fromCents, toCents } from '../../support/sisp-amount';
import { type ResolvedSharedConfig, routeUrl } from '../config';
import type { TokenVault } from '../tokens/token-vault';
import { signGatewayRequest } from './sign-gateway-request';

export interface TokenEnrollmentInput {
  ownerReference: string;
  minimumAmount: number | string;
}

export class RequestTokenEnrollmentAction {
  constructor(
    private readonly config: ResolvedSharedConfig,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly tokens: TokenRepository,
    private readonly vault: TokenVault,
  ) {}

  async handle(input: TokenEnrollmentInput): Promise<PaymentRequest> {
    this.vault.assertCurrentKey();

    const minimumAmountCents = validatedMinimumAmountCents(
      input,
      this.config.paymentValidation.maxAmount,
    );
    const credentials = this.credentialsResolver.resolve();
    const request = signGatewayRequest(this.config, credentials, {
      amount: fromCents(minimumAmountCents),
      currency: credentials.currency,
      transactionCode: TransactionCode.EnrollmentRequest,
      token: '',
      entityCode: '',
      referenceNumber: '',
      locale: 'pt_PT',
      purchaseRequest: '',
      urlMerchantResponse: routeUrl(this.config, 'tokens/callback'),
    });

    await this.tokens.create({
      pos_id: credentials.posId,
      owner_reference: input.ownerReference,
      minimum_amount_cents: minimumAmountCents,
      status: TokenStatus.Pending,
      enrollment_merchant_ref: request.merchantRef,
      enrollment_merchant_session: request.merchantSession,
    });

    return request;
  }
}

function validatedMinimumAmountCents(input: TokenEnrollmentInput, maxAmount: number): number {
  const minimumAmountCents = minimumAmountInCents(input.minimumAmount, maxAmount);
  const invalidFields = [
    ...(isOwnerReference(input.ownerReference) ? [] : ['ownerReference']),
    ...(minimumAmountCents === null ? ['minimumAmount'] : []),
  ];

  if (minimumAmountCents === null || invalidFields.length > 0) {
    throw new InvalidTokenEnrollmentError(invalidFields);
  }

  return minimumAmountCents;
}

function isOwnerReference(ownerReference: unknown): boolean {
  return (
    typeof ownerReference === 'string' &&
    ownerReference.trim() !== '' &&
    ownerReference.length <= TOKEN_OWNER_REFERENCE_MAX_LENGTH
  );
}

function minimumAmountInCents(minimumAmount: unknown, maxAmount: number): number | null {
  const amount = parseDecimalAmount(minimumAmount);

  if (amount === null || amount < 0.01 || amount > maxAmount) {
    return null;
  }

  return toCents(amount);
}
