import { UnableToGenerateUniquePaymentIdentifiersError } from '../../domain/errors/exceptions';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import type { SispCredentials } from '../../domain/value-objects/sisp-credentials';
import { isUniqueConstraintError, sleep } from '../../support/database-errors';
import { type GatewayRequestFields, signGatewayRequest } from '../actions/sign-gateway-request';
import { type IdentifierGenerationConfig, type ResolvedSispConfig, routeUrl } from '../config';

export class TokenRequestIdentifiersTakenError extends Error {
  constructor() {
    super('The generated token request identifiers already belong to another token request.');
  }
}

export function signTokenRequest(
  config: ResolvedSispConfig,
  credentials: SispCredentials,
  fields: Pick<
    GatewayRequestFields,
    'merchantRef' | 'merchantSession' | 'amount' | 'transactionCode' | 'token'
  >,
): PaymentRequest {
  return signGatewayRequest(config, credentials, {
    ...fields,
    currency: credentials.currency,
    entityCode: '',
    referenceNumber: '',
    locale: 'pt_PT',
    purchaseRequest: '',
    urlMerchantResponse: routeUrl(config, 'tokens/callback'),
  });
}

export async function withFreshIdentifiersOnCollision<T>(
  generation: IdentifierGenerationConfig,
  work: () => Promise<T>,
): Promise<T> {
  const attempts = Math.max(1, generation.maxAttempts);

  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (
        !isUniqueConstraintError(error) &&
        !(error instanceof TokenRequestIdentifiersTakenError)
      ) {
        throw error;
      }

      if (attempt >= attempts) {
        throw new UnableToGenerateUniquePaymentIdentifiersError(attempts);
      }

      await sleep(generation.collisionRetrySleepMs);
    }
  }
}
