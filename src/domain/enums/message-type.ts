export const MessageType = {
  Purchase: '8',
  ServicePayment: 'P',
  PhoneRecharge: 'M',
  EnrollmentRequest: 'A',
  TokenPayment: 'B',
  TokenCancel: 'C',
  TotalReversal: '10',
  PartialRefund: '?',
  Error: '6',
} as const;

export type MessageType = (typeof MessageType)[keyof typeof MessageType];

export const SUCCESS_MESSAGE_TYPES: readonly string[] = [
  MessageType.Purchase,
  MessageType.ServicePayment,
  MessageType.PhoneRecharge,
  MessageType.TokenPayment,
  MessageType.TotalReversal,
  MessageType.PartialRefund,
];

export const TOKEN_LIFECYCLE_MESSAGE_TYPES: readonly string[] = [
  MessageType.EnrollmentRequest,
  MessageType.TokenCancel,
];

export function isSuccessMessageType(value: string): boolean {
  return SUCCESS_MESSAGE_TYPES.includes(value);
}

export function isErrorMessageType(value: string): boolean {
  return value === MessageType.Error;
}

export function isTokenLifecycleMessageType(value: string): boolean {
  return TOKEN_LIFECYCLE_MESSAGE_TYPES.includes(value);
}

export function isReversalMessageType(value: string): boolean {
  return value === MessageType.TotalReversal || value === MessageType.PartialRefund;
}
