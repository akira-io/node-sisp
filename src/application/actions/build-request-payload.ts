import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import {
  isTokenLifecycleTransactionCode,
  TransactionCode,
  UNSUPPORTED_TOKEN_LIFECYCLE_PAYMENT_MESSAGE,
} from '../../domain/enums/transaction-code';
import {
  InvalidServicePaymentReferenceError,
  MissingThreeDSecureDataError,
  TransactionStateError,
} from '../../domain/errors/exceptions';
import {
  isServiceEntityCode,
  isServiceReferenceNumber,
} from '../../domain/service-payment-reference';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import {
  hasThreeDSecureData,
  missingThreeDSecureFields,
  type PaymentRequestData,
} from '../../domain/value-objects/payment-request-data';
import { generatePaymentFingerprint } from '../../infrastructure/fingerprints/payment-fingerprint';
import { computeToken } from '../../infrastructure/fingerprints/token';
import { type ResolvedSharedConfig, routeUrl } from '../config';
import { buildPurchaseRequest } from './build-purchase-request';

export class BuildRequestPayloadAction {
  constructor(
    private readonly config: ResolvedSharedConfig,
    private readonly credentialsResolver: CredentialsResolver,
  ) {}

  handle(data: PaymentRequestData): PaymentRequest {
    const transactionCode = data.transactionCode ?? this.config.transactionCode;
    if (isTokenLifecycleTransactionCode(transactionCode)) {
      throw new TransactionStateError(UNSUPPORTED_TOKEN_LIFECYCLE_PAYMENT_MESSAGE);
    }
    const credentials = this.credentialsResolver.resolve();

    const request: Omit<PaymentRequest, 'fingerprint'> = {
      posID: credentials.posId,
      merchantRef: data.merchantRef ?? this.config.generators.merchantReference(),
      merchantSession: data.merchantSession ?? this.config.generators.merchantSession(),
      amount: data.amount,
      currency: data.currency ?? credentials.currency,
      is3DSec: credentials.is3DSec,
      urlMerchantResponse: credentials.urlMerchantResponse ?? routeUrl(this.config, 'callback'),
      languageMessages: credentials.languageMessages,
      timeStamp: data.timeStamp ?? this.config.generators.timeStamp(),
      fingerprintversion: credentials.fingerprintVersion,
      transactionCode,
      token: data.token ?? '',
      entityCode: data.entityCode ?? '',
      referenceNumber: data.referenceNumber ?? '',
      locale: data.locale ?? 'pt_PT',
      purchaseRequest: this.buildPurchaseRequestIfNeeded(data, credentials.is3DSec),
    };

    ensureServicePaymentReference(request);

    const fingerprint = generatePaymentFingerprint(computeToken(credentials.posAutCode), {
      amount: request.amount,
      timeStamp: request.timeStamp,
      merchantRef: request.merchantRef,
      merchantSession: request.merchantSession,
      posID: request.posID,
      currency: request.currency,
      transactionCode: request.transactionCode,
    });

    return Object.freeze({ ...request, fingerprint });
  }

  private buildPurchaseRequestIfNeeded(data: PaymentRequestData, is3DSec: string): string {
    if (is3DSec !== '1') {
      return '';
    }

    if (!hasThreeDSecureData(data)) {
      throw new MissingThreeDSecureDataError(missingThreeDSecureFields(data));
    }

    return buildPurchaseRequest({
      email: data.customerEmail as string,
      country: data.customerCountry as string,
      city: data.customerCity as string,
      address: data.customerAddress as string,
      postalCode: data.customerPostalCode as string,
      phone: data.customerPhone,
    });
  }
}

function ensureServicePaymentReference(
  request: Pick<PaymentRequest, 'transactionCode' | 'entityCode' | 'referenceNumber'>,
): void {
  if (request.transactionCode !== TransactionCode.ServicePayment) {
    return;
  }

  const invalidFields = [
    ...(isServiceEntityCode(request.entityCode) ? [] : ['entityCode']),
    ...(isServiceReferenceNumber(request.referenceNumber) ? [] : ['referenceNumber']),
  ];

  if (invalidFields.length > 0) {
    throw new InvalidServicePaymentReferenceError(invalidFields);
  }
}
