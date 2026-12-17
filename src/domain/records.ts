import type { InvoiceStatus } from './enums/invoice-status';
import type { TokenStatus } from './enums/token-status';
import type { TransactionStatus } from './enums/transaction-status';

export interface TransactionRecord {
  id: number;
  merchant_ref: string;
  merchant_session: string;
  pos_id: string | null;
  amount: number;
  amount_cents: number;
  currency: string;
  status: TransactionStatus;
  transaction_code: string | null;
  entity_code: string | null;
  reference_number: string | null;
  tokenized: boolean;
  token_id: number | null;
  transaction_id: string | null;
  message_type: string | null;
  response_code: string | null;
  merchant_response: string | null;
  fingerprint: string | null;
  payload: unknown;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  customer_country: string | null;
  customer_city: string | null;
  customer_address: string | null;
  customer_postal_code: string | null;
  locale: string;
  cancelled_at: string | null;
  refunded_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface TransactionItemRecord {
  id: number;
  transaction_id: number;
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price_cents: number;
  total_price_cents: number;
  description: string | null;
  metadata: unknown;
  created_at: string | null;
  updated_at: string | null;
}

export interface TransactionAttemptRecord {
  id: number;
  transaction_id: number;
  attempt_number: number;
  merchant_ref: string;
  merchant_session: string;
  status: TransactionStatus;
  gateway_transaction_id: string | null;
  message_type: string | null;
  response_code: string | null;
  merchant_response: string | null;
  fingerprint: string | null;
  payload: unknown;
  callback_payload: unknown;
  failure_reason: string | null;
  submitted_at: string | null;
  callback_received_at: string | null;
  superseded_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface PaymentIntentRecord {
  id: number;
  idempotency_key: string;
  request_hash: string | null;
  transaction_id: number | null;
  status: string;
  failure_reason: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface InvoiceRecord {
  id: number;
  transaction_id: number;
  invoice_number: string;
  invoice_date: string;
  due_date: string | null;
  status: InvoiceStatus;
  customer_name: string | null;
  customer_email: string | null;
  customer_city: string | null;
  customer_address: string | null;
  customer_country: string | null;
  notes: string | null;
  pdf_path: string | null;
  metadata: unknown;
  created_at: string | null;
  updated_at: string | null;
}

export interface TransactionLogRecord {
  id: number;
  transaction_id: number;
  source: string;
  changed_attributes: string[];
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface RequestMetadataRecord {
  id: number;
  transaction_id: number | null;
  ip_address: string;
  user_agent: string | null;
  referer: string | null;
  country_code: string | null;
  country_name: string | null;
  region: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  isp: string | null;
  device_type: string | null;
  browser: string | null;
  os: string | null;
  device_fingerprint: string | null;
  response_time_ms: number | null;
  api_version: string | null;
  is_vpn: boolean;
  is_proxy: boolean;
  is_mobile: boolean;
  risk_score: number;
  risk_reason: string | null;
  custom_metadata: unknown;
  created_at: string | null;
  updated_at: string | null;
}

export interface BlacklistRecord {
  id: number;
  type: string;
  value: string;
  reason: string | null;
  severity: string;
  notes: string | null;
  added_by: string | null;
  expires_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface TokenRecord {
  id: number;
  pos_id: string;
  owner_reference: string;
  token: string | null;
  token_hash: string | null;
  description: string | null;
  pan_last4: string | null;
  minimum_amount_cents: number;
  max_transactions: number | null;
  max_amount_cents: number | null;
  limit_date: string | null;
  status: TokenStatus;
  enrollment_merchant_ref: string;
  enrollment_merchant_session: string;
  cancellation_merchant_ref: string | null;
  cancellation_merchant_session: string | null;
  enrollment_message_id: string | null;
  cancellation_message_id: string | null;
  activated_at: string | null;
  cancelled_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}
