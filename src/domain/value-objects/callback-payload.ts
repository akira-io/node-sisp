export type UnverifiedDccMetadata =
  | { readonly verified: false; readonly status: 'not-selected' | 'incomplete' }
  | {
      readonly verified: false;
      readonly status: 'selected';
      readonly amount: string;
      readonly currency: string;
      readonly markup: string;
      readonly rate: string;
    };

export interface CallbackPayload {
  readonly merchantRef: string;
  readonly merchantSession: string;
  readonly timeStamp: string;
  readonly amount: string | number;
  readonly currency: string;
  readonly transactionCode: string;
  readonly transactionID: string | number;
  readonly messageType: string;
  readonly merchantResponse: string;
  readonly responseCode: string;
  readonly fingerprint: string;
  readonly posID: string;
  readonly messageID: string;
  readonly pan: string;
  readonly clearingPeriod: string;
  readonly reference: string;
  readonly entityCode: string;
  readonly clientReceipt: string;
  readonly additionalErrorMessage: string;
  readonly errorCode: string;
  readonly errorDetail: string;
  readonly errorDescription: string;
  readonly screenError: string;
  readonly language: string;
  readonly fingerprintVersion: string;
  readonly merchantRespCp: string;
  readonly reloadCode: string;
  readonly amountProvided: boolean;
  readonly currencyProvided: boolean;
  readonly transactionCodeProvided: boolean;
  readonly posIDProvided: boolean;
  readonly dcc?: UnverifiedDccMetadata;
}

export function callbackPayloadFrom(data: Record<string, unknown>): CallbackPayload {
  const dcc = readDccMetadata(data);

  return Object.freeze({
    ...(dcc === undefined ? {} : { dcc }),
    merchantRef: text(data.merchantRespMerchantRef),
    merchantSession: text(data.merchantRespMerchantSession),
    timeStamp: text(data.merchantRespTimeStamp),
    amount: scalar(data.merchantRespPurchaseAmount) ?? 0,
    currency: text(data.currency),
    transactionCode: text(data.transactionCode),
    transactionID: scalar(data.merchantRespTid) ?? '',
    messageType: text(data.messageType),
    merchantResponse: text(data.merchantResp),
    responseCode: text(data.merchantRespCP),
    fingerprint: text(data.resultFingerPrint),
    posID: text(data.posID),
    messageID: text(data.merchantRespMessageID),
    pan: text(data.merchantRespPan),
    clearingPeriod: text(data.merchantRespCP),
    reference: text(data.merchantRespReferenceNumber),
    entityCode: text(data.merchantRespEntityCode),
    clientReceipt: text(data.merchantRespClientReceipt),
    additionalErrorMessage: text(data.merchantRespAdditionalErrorMessage),
    errorCode: text(data.merchantRespErrorCode),
    errorDetail: text(data.merchantRespErrorDetail),
    errorDescription: text(data.merchantRespErrorDescription),
    screenError: text(data.merchantRespScreenError),
    language: text(data.languageMessages),
    fingerprintVersion: text(data.resultFingerPrintVersion),
    merchantRespCp: text(data.merchantRespCP),
    reloadCode: text(data.merchantRespReloadCode),
    amountProvided: 'merchantRespPurchaseAmount' in data,
    currencyProvided: 'currency' in data,
    transactionCodeProvided: 'transactionCode' in data,
    posIDProvided: 'posID' in data,
  });
}

export function callbackPayloadToFormFields(
  payload: CallbackPayload,
): Record<string, string | number> {
  return {
    ...dccFormFields(payload.dcc),
    ...(payload.amountProvided ? { merchantRespPurchaseAmount: payload.amount } : {}),
    ...(payload.currencyProvided ? { currency: payload.currency } : {}),
    ...(payload.transactionCodeProvided ? { transactionCode: payload.transactionCode } : {}),
    ...(payload.posIDProvided ? { posID: payload.posID } : {}),
    merchantRespMerchantRef: payload.merchantRef,
    merchantRespMerchantSession: payload.merchantSession,
    merchantRespTimeStamp: payload.timeStamp,
    merchantRespTid: payload.transactionID,
    messageType: payload.messageType,
    merchantResp: payload.merchantResponse,
    merchantRespCP: payload.merchantRespCp,
    resultFingerPrint: payload.fingerprint,
    merchantRespMessageID: payload.messageID,
    merchantRespPan: payload.pan,
    merchantRespReferenceNumber: payload.reference,
    merchantRespEntityCode: payload.entityCode,
    merchantRespClientReceipt: payload.clientReceipt,
    merchantRespAdditionalErrorMessage: payload.additionalErrorMessage,
    merchantRespErrorCode: payload.errorCode,
    merchantRespErrorDetail: payload.errorDetail,
    merchantRespErrorDescription: payload.errorDescription,
    merchantRespScreenError: payload.screenError,
    languageMessages: payload.language,
    resultFingerPrintVersion: payload.fingerprintVersion,
    merchantRespReloadCode: payload.reloadCode,
  };
}

function readDccMetadata(data: Record<string, unknown>): UnverifiedDccMetadata | undefined {
  if (data.dcc === 'N') {
    return Object.freeze({ verified: false, status: 'not-selected' });
  }

  if (data.dcc !== 'Y') {
    return undefined;
  }

  const amount = text(data.dccAmount).trim();
  const currency = text(data.dccCurrency).trim();
  const markup = text(data.dccMarkup).trim();
  const rate = text(data.dccRate).trim();
  const decimal = /^\d{1,13}(?:\.\d{1,12})?$/;

  if (
    !decimal.test(amount) ||
    !/^[A-Z]{3}$/.test(currency) ||
    !decimal.test(markup) ||
    !decimal.test(rate)
  ) {
    return Object.freeze({ verified: false, status: 'incomplete' });
  }

  return Object.freeze({ verified: false, status: 'selected', amount, currency, markup, rate });
}

function dccFormFields(dcc: UnverifiedDccMetadata | undefined): Record<string, string> {
  if (dcc === undefined) {
    return {};
  }

  if (dcc.status === 'selected') {
    return {
      dcc: 'Y',
      dccAmount: dcc.amount,
      dccCurrency: dcc.currency,
      dccMarkup: dcc.markup,
      dccRate: dcc.rate,
    };
  }

  return { dcc: dcc.status === 'not-selected' ? 'N' : 'Y' };
}

function text(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number') {
    return String(value);
  }

  return '';
}

function scalar(value: unknown): string | number | null {
  if (typeof value === 'string' || typeof value === 'number') {
    return value;
  }

  return null;
}
