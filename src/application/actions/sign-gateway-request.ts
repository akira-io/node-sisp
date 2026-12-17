import { TransactionCode } from '../../domain/enums/transaction-code';
import { InvalidTokenCancellationError } from '../../domain/errors/exceptions';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import type { SispCredentials } from '../../domain/value-objects/sisp-credentials';
import { generatePaymentFingerprint } from '../../infrastructure/fingerprints/payment-fingerprint';
import { computeToken } from '../../infrastructure/fingerprints/token';
import { parseDecimalAmount } from '../../infrastructure/http/validate-payment-input';
import type { ResolvedSharedConfig } from '../config';

export interface GatewayRequestFields {
  merchantRef?: string | null;
  merchantSession?: string | null;
  amount: number;
  currency: string;
  timeStamp?: string | null;
  transactionCode: string;
  token: string;
  entityCode: string;
  referenceNumber: string;
  locale: string;
  purchaseRequest: string;
  urlMerchantResponse: string;
}

export function signGatewayRequest(
  config: ResolvedSharedConfig,
  credentials: SispCredentials,
  fields: GatewayRequestFields,
): PaymentRequest {
  if (
    fields.transactionCode === TransactionCode.TokenCancel &&
    parseDecimalAmount(fields.amount) !== 0
  ) {
    throw new InvalidTokenCancellationError(['amount']);
  }

  const request: Omit<PaymentRequest, 'fingerprint'> = {
    posID: credentials.posId,
    merchantRef: fields.merchantRef ?? config.generators.merchantReference(),
    merchantSession: fields.merchantSession ?? config.generators.merchantSession(),
    amount: fields.amount,
    currency: fields.currency,
    is3DSec: credentials.is3DSec,
    urlMerchantResponse: fields.urlMerchantResponse,
    languageMessages: credentials.languageMessages,
    timeStamp: fields.timeStamp ?? config.generators.timeStamp(),
    fingerprintversion: credentials.fingerprintVersion,
    transactionCode: fields.transactionCode,
    token: fields.token,
    entityCode: fields.entityCode,
    referenceNumber: fields.referenceNumber,
    locale: fields.locale,
    purchaseRequest: fields.purchaseRequest,
  };

  const fingerprint = generatePaymentFingerprint(computeToken(credentials.posAutCode), {
    amount: request.amount,
    timeStamp: request.timeStamp,
    merchantRef: request.merchantRef,
    merchantSession: request.merchantSession,
    posID: request.posID,
    currency: request.currency,
    transactionCode: request.transactionCode,
    entityCode: request.entityCode,
    referenceNumber: request.referenceNumber,
    token: request.token,
  });

  return Object.freeze({ ...request, fingerprint });
}
