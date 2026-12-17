import { UnableToGenerateUniquePaymentIdentifiersError } from '../../domain/errors/exceptions';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import type { SispCredentials } from '../../domain/value-objects/sisp-credentials';
import { isUniqueConstraintError, sleep } from '../../support/database-errors';
import { MERCHANT_IDENTIFIER_MAX_LENGTH } from '../../support/generators';
import { type GatewayRequestFields, signGatewayRequest } from '../actions/sign-gateway-request';
import {
  type IdentifierGenerationConfig,
  type ResolvedSispConfig,
  routeUrl,
  type SispGenerators,
} from '../config';

export class TokenRequestIdentifiersTakenError extends Error {
  constructor() {
    super('The generated token request identifiers already belong to another token request.');
  }
}

export function fixedWidthIdentifiers(
  generators: SispGenerators,
  refuse: (invalidFields: string[]) => Error,
): { merchantRef: string; merchantSession: string } {
  const merchantRef = generators.merchantReference();
  const merchantSession = generators.merchantSession();
  const invalidFields = [
    ...(isFixedWidth(merchantRef) ? [] : ['merchantRef']),
    ...(isFixedWidth(merchantSession) ? [] : ['merchantSession']),
  ];

  if (invalidFields.length > 0) {
    throw refuse(invalidFields);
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
