import type { ColumnSpec, TableSpec } from './spec';
import { TIMESTAMPS } from './timestamps';

const REFERENCE: ColumnSpec['type'] = { kind: 'string', length: 15 };
const MESSAGE_ID: ColumnSpec['type'] = { kind: 'string', length: 20 };

export const tokens: TableSpec = {
  key: 'tokens',
  columns: [
    { name: 'id', type: { kind: 'id' } },
    { name: 'pos_id', type: { kind: 'string', length: 8 }, notNull: true },
    { name: 'owner_reference', type: { kind: 'string' }, notNull: true },
    { name: 'token', type: { kind: 'text' } },
    { name: 'token_hash', type: { kind: 'string', length: 64 } },
    { name: 'description', type: { kind: 'string', length: 100 } },
    { name: 'pan_last4', type: { kind: 'string', length: 4 } },
    { name: 'minimum_amount_cents', type: { kind: 'bigint' }, notNull: true },
    { name: 'max_transactions', type: { kind: 'integer' } },
    { name: 'max_amount_cents', type: { kind: 'bigint' } },
    { name: 'limit_date', type: { kind: 'string', length: 10 } },
    { name: 'status', type: { kind: 'string' }, notNull: true, default: 'pending' },
    { name: 'enrollment_merchant_ref', type: REFERENCE, notNull: true },
    { name: 'enrollment_merchant_session', type: REFERENCE, notNull: true },
    { name: 'cancellation_merchant_ref', type: REFERENCE },
    { name: 'cancellation_merchant_session', type: REFERENCE },
    { name: 'enrollment_message_id', type: MESSAGE_ID },
    { name: 'cancellation_message_id', type: MESSAGE_ID },
    { name: 'activated_at', type: { kind: 'timestamp' } },
    { name: 'cancelled_at', type: { kind: 'timestamp' } },
    ...TIMESTAMPS,
  ],
  uniques: [
    ['pos_id', 'token_hash'],
    ['enrollment_merchant_ref', 'enrollment_merchant_session'],
    ['cancellation_merchant_ref', 'cancellation_merchant_session'],
  ],
  indexes: [['owner_reference']],
};

export const tokenRequestPairs: TableSpec = {
  key: 'tokenRequestPairs',
  columns: [
    { name: 'id', type: { kind: 'id' } },
    { name: 'merchant_ref', type: REFERENCE, notNull: true },
    { name: 'merchant_session', type: REFERENCE, notNull: true },
    { name: 'token_id', type: { kind: 'bigint' }, notNull: true },
    { name: 'created_at', type: { kind: 'timestamp' } },
  ],
  uniques: [['merchant_ref', 'merchant_session']],
  indexes: [],
};
