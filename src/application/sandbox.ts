import type { CredentialsResolver } from '../core/contracts/credentials-resolver';
import { MessageType } from '../domain/enums/message-type';
import { TransactionCode } from '../domain/enums/transaction-code';
import {
  type CallbackPayload,
  callbackPayloadFrom,
} from '../domain/value-objects/callback-payload';
import {
  type PaymentRequestData,
  paymentCurrency,
} from '../domain/value-objects/payment-request-data';
import { generateCallbackFingerprint } from '../infrastructure/fingerprints/callback-fingerprint';
import { computeToken } from '../infrastructure/fingerprints/token';
import { randomCharacters } from '../support/generators';
import type { ResolvedSharedConfig } from './config';
import { sandboxCancellationFields } from './sandbox-token-cancellation';
import { sandboxEnrollmentFields } from './sandbox-token-enrollment';

type ResolvedCredentials = ReturnType<CredentialsResolver['resolve']>;

export type SandboxStatus = 'success' | 'failed' | 'service-payment';

export const TAMPERED_FINGERPRINT = 'tampered-fingerprint';

const ROUTE_ONLY_STATUSES = ['cancelled', 'tampered'];

export function isSandboxStatus(status: unknown): status is SandboxStatus {
  return status === 'success' || status === 'failed' || status === 'service-payment';
}

export interface SandboxErrorOverrides {
  readonly errorCode?: string;
  readonly errorDescription?: string;
  readonly errorDetail?: string;
  readonly additionalErrorMessage?: string;
}

export const OBSERVED_SANDBOX_DECLINE = Object.freeze({
  errorCode: 'F',
  errorDescription: 'FALHA NA AUTENTICACAO CLIENTE',
  errorDetail: 'FALHA NA AUTENTICACAO CLIENTE',
  additionalErrorMessage: 'FALHA NA AUTENTICACAO CLIENTE',
});

export class BuildSandboxPayloadAction {
  constructor(
    private readonly config: ResolvedSharedConfig,
    private readonly credentialsResolver: CredentialsResolver,
  ) {}

  tokenRequestFields(
    data: PaymentRequestData,
    status: 'success' | 'tampered',
  ): Record<string, string> {
    const credentials = this.credentialsResolver.resolve();

    if (!credentials.sandbox) {
      throw new Error('Sandbox payloads can only be generated when SISP sandbox mode is enabled.');
    }

    const identifiers = {
      merchantRef: data.merchantRef ?? this.config.generators.merchantReference(),
      merchantSession: data.merchantSession ?? this.config.generators.merchantSession(),
      timeStamp: data.timeStamp ?? this.config.generators.timeStamp(),
    };
    const secret = computeToken(credentials.posAutCode);
    const fields =
      data.transactionCode === TransactionCode.TokenCancel
        ? sandboxCancellationFields(identifiers, secret)
        : sandboxEnrollmentFields(identifiers, secret);

    return status === 'tampered' ? { ...fields, resultFingerPrint: TAMPERED_FINGERPRINT } : fields;
  }

  handle(
    data: PaymentRequestData,
    status: SandboxStatus = 'success',
    errorOverrides: SandboxErrorOverrides = {},
  ): CallbackPayload {
    const credentials = this.credentialsResolver.resolve();

    if (!credentials.sandbox) {
      throw new Error('Sandbox payloads can only be generated when SISP sandbox mode is enabled.');
    }

    if (ROUTE_ONLY_STATUSES.includes(status)) {
      throw new Error(
        `The ${status} outcome is built by the sandbox route, not by a callback payload.`,
      );
    }

    if (!isSandboxStatus(status)) {
      throw new Error('Invalid sandbox status. Expected success, failed, or service-payment.');
    }

    const identifiers: CallbackIdentifiers = {
      merchantRef: data.merchantRef ?? this.config.generators.merchantReference(),
      merchantSession: data.merchantSession ?? this.config.generators.merchantSession(),
      timeStamp: data.timeStamp ?? this.config.generators.timeStamp(),
    };

    const post =
      status === 'failed'
        ? errorPost(identifiers, credentials.fingerprintVersion, errorOverrides)
        : successPost(
            identifiers,
            data,
            credentials,
            this.config,
            status === 'service-payment' ? MessageType.ServicePayment : MessageType.Purchase,
          );

    const fingerprint = generateCallbackFingerprint(
      computeToken(credentials.posAutCode),
      callbackPayloadFrom(post),
    );

    return callbackPayloadFrom({ ...post, resultFingerPrint: fingerprint });
  }
}

interface CallbackIdentifiers {
  merchantRef: string;
  merchantSession: string;
  timeStamp: string;
}

function errorPost(
  identifiers: CallbackIdentifiers,
  fingerprintVersion: string,
  overrides: SandboxErrorOverrides,
): Record<string, unknown> {
  return {
    messageType: MessageType.Error,
    merchantRespMessageID: `MSG-${randomToken(8)}`,
    merchantRespErrorCode: overrides.errorCode ?? OBSERVED_SANDBOX_DECLINE.errorCode,
    merchantRespErrorDetail: overrides.errorDetail ?? OBSERVED_SANDBOX_DECLINE.errorDetail,
    merchantRespErrorDescription:
      overrides.errorDescription ?? OBSERVED_SANDBOX_DECLINE.errorDescription,
    merchantRespMerchantRef: identifiers.merchantRef,
    merchantRespMerchantSession: identifiers.merchantSession,
    merchantRespAdditionalErrorMessage:
      overrides.additionalErrorMessage ?? OBSERVED_SANDBOX_DECLINE.additionalErrorMessage,
    merchantRespTimeStamp: identifiers.timeStamp,
    languageMessages: 'EN',
    resultFingerPrintVersion: fingerprintVersion,
  };
}

function successPost(
  identifiers: CallbackIdentifiers,
  data: PaymentRequestData,
  credentials: ResolvedCredentials,
  config: ResolvedSharedConfig,
  messageType: string,
): Record<string, unknown> {
  return {
    messageType,
    merchantRespCP: '01',
    merchantRespTid: `FAKE${randomToken(8)}`,
    merchantRespMerchantRef: identifiers.merchantRef,
    merchantRespMerchantSession: identifiers.merchantSession,
    merchantRespPurchaseAmount: data.amount,
    merchantRespMessageID: `MSG-${randomToken(8)}`,
    merchantRespPan: '****-****-****-1234',
    merchantResp: '00',
    merchantRespTimeStamp: identifiers.timeStamp,
    merchantRespReferenceNumber: data.referenceNumber ?? '',
    merchantRespEntityCode: data.entityCode ?? '',
    merchantRespClientReceipt: `RECEIPT-${randomToken(8)}`,
    merchantRespAdditionalErrorMessage: '',
    posID: credentials.posId,
    currency: paymentCurrency(data, credentials.currency),
    transactionCode: data.transactionCode ?? config.transactionCode,
  };
}

const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function randomToken(length: number): string {
  return randomCharacters(TOKEN_ALPHABET, length);
}
