import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import type { TokenRepository } from '../../core/contracts/storage';
import { TokenStatus } from '../../domain/enums/token-status';
import { TransactionCode } from '../../domain/enums/transaction-code';
import {
  InvalidTokenEnrollmentError,
  UnableToGenerateUniquePaymentIdentifiersError,
} from '../../domain/errors/exceptions';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import type { SispCredentials } from '../../domain/value-objects/sisp-credentials';
import { TOKEN_OWNER_REFERENCE_MAX_LENGTH } from '../../domain/value-objects/token-summary';
import { parseDecimalAmount } from '../../infrastructure/http/validate-payment-input';
import { isUniqueConstraintError, sleep } from '../../support/database-errors';
import { MERCHANT_IDENTIFIER_MAX_LENGTH } from '../../support/generators';
import { fromCents, toCents } from '../../support/sisp-amount';
import { type ResolvedSispConfig, routeUrl, type SispGenerators } from '../config';
import type { TokenVault } from '../tokens/token-vault';
import { signGatewayRequest } from './sign-gateway-request';

export interface TokenEnrollmentInput {
  ownerReference: string;
  minimumAmount: number | string;
}

export class RequestTokenEnrollmentAction {
  constructor(
    private readonly config: ResolvedSispConfig,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly tokens: TokenRepository,
    private readonly tokenVault: () => TokenVault,
  ) {}

  async handle(input: TokenEnrollmentInput): Promise<PaymentRequest> {
    this.tokenVault().assertCurrentKey();

    const enrollment = validatedEnrollment(input, this.config.paymentValidation.maxAmount);
    const credentials = this.credentialsResolver.resolve();
    const { maxAttempts, collisionRetrySleepMs } = this.config.identifierGeneration;
    const attempts = Math.max(1, maxAttempts);

    for (let attempt = 1; ; attempt++) {
      const request = this.signedRequest(credentials, enrollment.minimumAmountCents);

      try {
        await this.tokens.create({
          pos_id: credentials.posId,
          owner_reference: enrollment.ownerReference,
          minimum_amount_cents: enrollment.minimumAmountCents,
          status: TokenStatus.Pending,
          enrollment_merchant_ref: request.merchantRef,
          enrollment_merchant_session: request.merchantSession,
        });

        return request;
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }

        if (attempt >= attempts) {
          throw new UnableToGenerateUniquePaymentIdentifiersError(attempts);
        }

        await sleep(collisionRetrySleepMs);
      }
    }
  }

  private signedRequest(credentials: SispCredentials, minimumAmountCents: number): PaymentRequest {
    return signGatewayRequest(this.config, credentials, {
      ...fixedWidthIdentifiers(this.config.generators),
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
  }
}

interface ValidatedEnrollment {
  ownerReference: string;
  minimumAmountCents: number;
}

function validatedEnrollment(input: TokenEnrollmentInput, maxAmount: number): ValidatedEnrollment {
  const ownerReference = validOwnerReference(input.ownerReference);
  const minimumAmountCents = minimumAmountInCents(input.minimumAmount, maxAmount);

  if (ownerReference === null || minimumAmountCents === null) {
    throw new InvalidTokenEnrollmentError([
      ...(ownerReference === null ? ['ownerReference'] : []),
      ...(minimumAmountCents === null ? ['minimumAmount'] : []),
    ]);
  }

  return { ownerReference, minimumAmountCents };
}

function fixedWidthIdentifiers(generators: SispGenerators): {
  merchantRef: string;
  merchantSession: string;
} {
  const merchantRef = generators.merchantReference();
  const merchantSession = generators.merchantSession();
  const invalidFields = [
    ...(isFixedWidth(merchantRef) ? [] : ['merchantRef']),
    ...(isFixedWidth(merchantSession) ? [] : ['merchantSession']),
  ];

  if (invalidFields.length > 0) {
    throw new InvalidTokenEnrollmentError(invalidFields);
  }

  return { merchantRef, merchantSession };
}

function isFixedWidth(identifier: unknown): boolean {
  return (
    typeof identifier === 'string' &&
    identifier.length === MERCHANT_IDENTIFIER_MAX_LENGTH &&
    identifier.trim() === identifier
  );
}

function validOwnerReference(ownerReference: unknown): string | null {
  if (typeof ownerReference !== 'string') {
    return null;
  }

  const trimmed = ownerReference.trim();

  return trimmed !== '' && trimmed.length <= TOKEN_OWNER_REFERENCE_MAX_LENGTH ? trimmed : null;
}

function minimumAmountInCents(minimumAmount: unknown, maxAmount: number): number | null {
  const amount = parseDecimalAmount(minimumAmount);

  if (amount === null || amount < 0.01 || amount > maxAmount) {
    return null;
  }

  return toCents(amount);
}
