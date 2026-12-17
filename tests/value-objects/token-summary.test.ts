import { describe, expect, it } from 'vitest';
import { TokenStatus } from '../../src';
import type { TokenRecord } from '../../src/domain/records';
import { tokenSummaryFrom } from '../../src/domain/value-objects/token-summary';

const SEALED_TOKEN = 'sisp.v2:sealed-token-envelope';
const TOKEN_HASH = 'a'.repeat(64);

const record: TokenRecord = {
  id: 7,
  pos_id: '90051',
  owner_reference: 'customer-42',
  token: SEALED_TOKEN,
  token_hash: TOKEN_HASH,
  description: 'Visa ending 4242',
  pan_last4: '4242',
  minimum_amount_cents: 1050,
  max_transactions: 12,
  max_amount_cents: 500000,
  limit_date: '2027-12-31',
  status: TokenStatus.Active,
  enrollment_merchant_ref: 'RTOKEN0000001',
  enrollment_merchant_session: 'STOKEN0000001',
  cancellation_merchant_ref: null,
  cancellation_merchant_session: null,
  enrollment_message_id: 'MSG-1',
  cancellation_message_id: null,
  activated_at: '2026-12-17 10:05:00',
  cancelled_at: null,
  created_at: '2026-12-17 10:00:00',
  updated_at: '2026-12-17 10:05:00',
};

describe('tokenSummaryFrom', () => {
  it('maps the record to a summary with amounts in units', () => {
    expect(tokenSummaryFrom(record)).toEqual({
      id: 7,
      ownerReference: 'customer-42',
      status: TokenStatus.Active,
      description: 'Visa ending 4242',
      panLast4: '4242',
      minimumAmount: 10.5,
      maxTransactions: 12,
      maxAmount: 5000,
      limitDate: '2027-12-31',
      usedTransactions: 0,
      usedAmount: 0,
    });
  });

  it('keeps an unlimited maximum amount as null', () => {
    expect(tokenSummaryFrom({ ...record, max_amount_cents: null }).maxAmount).toBeNull();
  });

  it('never serializes the token or its hash', () => {
    const json = JSON.stringify(tokenSummaryFrom(record));

    expect(json).not.toContain('"token"');
    expect(json).not.toContain('"token_hash"');
    expect(json).not.toContain(SEALED_TOKEN);
    expect(json).not.toContain(TOKEN_HASH);
  });
});
