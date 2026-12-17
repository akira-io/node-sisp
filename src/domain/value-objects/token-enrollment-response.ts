export interface TokenEnrollmentResponse {
  readonly messageType: string;
  readonly merchantRef: string;
  readonly merchantSession: string;
  readonly messageID: string;
  readonly merchantResponse: string;
  readonly clearingPeriod: string;
  readonly transactionID: string;
  readonly timeStamp: string;
  readonly pan: string;
  readonly token: string;
  readonly tokenDescription: string;
  readonly maxAmountAllowed: string;
  readonly maxNumberOfTransactions: string;
  readonly limitDate: string;
  readonly fingerprint: string;
  toJSON(): Omit<TokenEnrollmentResponse, 'token' | 'toJSON'>;
}

export function isGatewayTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value);
}

export function tokenEnrollmentResponseFrom(
  data: Record<string, unknown>,
): TokenEnrollmentResponse | null {
  const token = text(data.token).trim();
  const maxAmountAllowed = text(data.maxAmountAllowed);
  const maxNumberOfTransactions = text(data.maxNumberOfTransactions);
  const limitDate = text(data.limitDate);
  const timeStamp = text(data.merchantRespTimeStamp);
  const pan = text(data.merchantRespPan);

  if (
    !/^\d{9}$/.test(token) ||
    pan.length < 4 ||
    !isGatewayTimestamp(timeStamp) ||
    !/^\d{1,13}(?:\.\d{1,3})?$/.test(maxAmountAllowed.trim()) ||
    !/^\d{1,2}$/.test(maxNumberOfTransactions.trim()) ||
    !isCalendarDate(limitDate)
  ) {
    return null;
  }

  const visible = Object.freeze({
    messageType: text(data.messageType),
    merchantRef: text(data.merchantRespMerchantRef),
    merchantSession: text(data.merchantRespMerchantSession),
    messageID: text(data.merchantRespMessageID),
    merchantResponse: text(data.merchantResp),
    clearingPeriod: text(data.merchantRespCP),
    transactionID: text(data.merchantRespTid),
    timeStamp,
    pan,
    tokenDescription: text(data.tokenDescription),
    maxAmountAllowed,
    maxNumberOfTransactions,
    limitDate,
    fingerprint: text(data.resultFingerPrint),
  });

  const response = {
    ...visible,
    toJSON: () => visible,
  } as TokenEnrollmentResponse;

  Object.defineProperty(response, 'token', { value: token, enumerable: false });
  Object.defineProperty(response, 'toJSON', { enumerable: false });

  return Object.freeze(response);
}

function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (match === null) {
    return false;
  }

  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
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
