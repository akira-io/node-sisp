export const tokenLifecycleCases: Record<string, unknown>[] = [
  { messageType: 'A', merchantResp: '0' },
  { messageType: 'C', merchantResp: '0' },
  { messageType: 'A', transactionCode: '5' },
  { messageType: 'C', transactionCode: '7' },
  { messageType: 'A', transactionCode: '1', merchantRespPurchaseAmount: '9999' },
  { messageType: 'C', transactionCode: '1', currency: '840' },
  { messageType: '8', transactionCode: '5' },
  { messageType: '8', transactionCode: '7' },
  { messageType: '6', transactionCode: '5' },
  { messageType: '6', transactionCode: '7' },
];

export const paymentCases = [
  { messageType: '8', transactionCode: '1' },
  { messageType: 'P', transactionCode: '2' },
  { messageType: 'M', transactionCode: '3' },
  { messageType: 'B', transactionCode: '6' },
];
