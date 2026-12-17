import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import { isTokenLifecycleTransactionCode } from '../../domain/enums/transaction-code';
import {
  InvalidServicePaymentReferenceError,
  MissingThreeDSecureDataError,
  UnsupportedTokenLifecyclePaymentError,
} from '../../domain/errors/exceptions';
import {
  acceptsServiceReference,
  carriesServiceReference,
  SERVICE_REFERENCE_FIELDS,
} from '../../domain/service-payment-reference';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import {
  hasThreeDSecureData,
  missingThreeDSecureFields,
  type PaymentRequestData,
  paymentCurrency,
} from '../../domain/value-objects/payment-request-data';
import { type ResolvedSharedConfig, routeUrl } from '../config';
import { buildPurchaseRequest } from './build-purchase-request';
import { type GatewayRequestFields, signGatewayRequest } from './sign-gateway-request';

export class BuildRequestPayloadAction {
  constructor(
    private readonly config: ResolvedSharedConfig,
    private readonly credentialsResolver: CredentialsResolver,
  ) {}

  handle(data: PaymentRequestData): PaymentRequest {
    const transactionCode = data.transactionCode ?? this.config.transactionCode;
    if (isTokenLifecycleTransactionCode(transactionCode)) {
      throw new UnsupportedTokenLifecyclePaymentError();
    }
    const credentials = this.credentialsResolver.resolve();
    const purchaseRequest = this.buildPurchaseRequestIfNeeded(data, credentials.is3DSec);
    const fields: GatewayRequestFields = {
      merchantRef: data.merchantRef,
      merchantSession: data.merchantSession,
      amount: data.amount,
      currency: paymentCurrency(data, credentials.currency),
      timeStamp: data.timeStamp,
      transactionCode,
      token: data.token ?? '',
      entityCode: data.entityCode ?? '',
      referenceNumber: data.referenceNumber ?? '',
      locale: data.locale ?? 'pt_PT',
      purchaseRequest,
      urlMerchantResponse: credentials.urlMerchantResponse ?? routeUrl(this.config, 'callback'),
    };

    ensureServicePaymentReference(fields);

    return signGatewayRequest(this.config, credentials, fields);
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
  request: Pick<GatewayRequestFields, 'transactionCode' | 'entityCode' | 'referenceNumber'>,
): void {
  const { transactionCode } = request;

  if (!carriesServiceReference(transactionCode)) {
    return;
  }

  const invalidFields = SERVICE_REFERENCE_FIELDS.filter(
    (field) => !acceptsServiceReference(field, transactionCode, request[field]),
  );

  if (invalidFields.length > 0) {
    throw new InvalidServicePaymentReferenceError(invalidFields, transactionCode);
  }
}
