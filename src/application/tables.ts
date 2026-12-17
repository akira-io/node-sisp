export interface SispTables {
  transactions: string;
  transactionItems: string;
  transactionAttempts: string;
  paymentIntents: string;
  invoices: string;
  requestMetadata: string;
  rateLimits: string;
  blacklist: string;
  transactionLogs: string;
  tokens: string;
  tokenRequestPairs: string;
}

export const DEFAULT_TABLES: SispTables = {
  transactions: 'sisp_transactions',
  transactionItems: 'sisp_transaction_items',
  transactionAttempts: 'sisp_transaction_attempts',
  paymentIntents: 'sisp_payment_intents',
  invoices: 'sisp_invoices',
  requestMetadata: 'sisp_request_metadata',
  rateLimits: 'sisp_rate_limits',
  blacklist: 'sisp_blacklist',
  transactionLogs: 'sisp_transaction_logs',
  tokens: 'sisp_tokens',
  tokenRequestPairs: 'sisp_token_request_pairs',
};
