export const MerchantResponse = {
  Approved: 'C',
  TokenApproved: '0',
} as const;

export type MerchantResponse = (typeof MerchantResponse)[keyof typeof MerchantResponse];
