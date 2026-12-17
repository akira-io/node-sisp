import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import type { SispStorage } from '../../core/contracts/storage';
import { TokenStatus } from '../../domain/enums/token-status';
import { TransactionCode } from '../../domain/enums/transaction-code';
import { InvalidTokenEnrollmentError } from '../../domain/errors/exceptions';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import { TOKEN_OWNER_REFERENCE_MAX_LENGTH } from '../../domain/value-objects/token-summary';
import { parseDecimalAmount } from '../../infrastructure/http/validate-payment-input';
import { fromCents, toCents } from '../../support/sisp-amount';
import type { ResolvedSispConfig } from '../config';
import {
  fixedWidthIdentifiers,
  signTokenRequest,
  TokenRequestIdentifiersTakenError,
  withFreshIdentifiersOnCollision,
} from '../tokens/token-request';
import type { TokenVault } from '../tokens/token-vault';

export interface TokenEnrollmentInput {
  ownerReference: string;
  minimumAmount: number | string;
}

export class RequestTokenEnrollmentAction {
  constructor(
    private readonly config: ResolvedSispConfig,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly storage: SispStorage,
    private readonly tokenVault: () => TokenVault,
  ) {}

  async handle(input: TokenEnrollmentInput): Promise<PaymentRequest> {
    this.tokenVault().assertCurrentKey();

    const enrollment = validatedEnrollment(input, this.config.paymentValidation.maxAmount);
    const credentials = this.credentialsResolver.resolve();

    return withFreshIdentifiersOnCollision(this.config.identifierGeneration, async () => {
      const request = signTokenRequest(this.config, credentials, {
        ...fixedWidthIdentifiers(
          this.config.generators,
          (invalidFields) => new InvalidTokenEnrollmentError(invalidFields),
        ),
        amount: fromCents(enrollment.minimumAmountCents),
        transactionCode: TransactionCode.EnrollmentRequest,
        token: '',
      });

      await this.storage.transaction(async (tx) => {
        if (
          (await tx.tokens.findByCancellationRequest(
            request.merchantRef,
            request.merchantSession,
          )) !== null
        ) {
          throw new TokenRequestIdentifiersTakenError();
        }

        const token = await tx.tokens.create({
          pos_id: credentials.posId,
          owner_reference: enrollment.ownerReference,
          minimum_amount_cents: enrollment.minimumAmountCents,
          status: TokenStatus.Pending,
          enrollment_merchant_ref: request.merchantRef,
          enrollment_merchant_session: request.merchantSession,
        });

        await tx.tokenRequestPairs.claim({
          merchant_ref: request.merchantRef,
          merchant_session: request.merchantSession,
          token_id: token.id,
        });
      });

      return request;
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
