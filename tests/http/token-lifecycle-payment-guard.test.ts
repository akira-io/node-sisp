import { describe, expect, it } from 'vitest';
import { CanRetryPaymentAction } from '../../src/application/actions/can-retry-payment';
import { resolveConfig } from '../../src/application/config';
import { TransactionStatus } from '../../src/domain/enums/transaction-status';
import {
  TransactionStateError,
  UnsupportedTokenLifecyclePaymentError,
} from '../../src/domain/errors/exceptions';
import { guardErrorResult } from '../../src/infrastructure/http/guard-error-result';

const retry = new CanRetryPaymentAction(
  resolveConfig({
    allowRetry: true,
    is3DSec: '0',
    posId: 'test-terminal',
    posAutCode: 'test-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  }),
);
const failed = {
  status: TransactionStatus.Failed,
  customer_email: null,
  customer_country: null,
  customer_city: null,
  customer_address: null,
};

describe('token lifecycle payment guard', () => {
  it.each(['5', '7'])('rejects retry eligibility for unsupported operation %s', (code) => {
    expect(retry.handle({ ...failed, transaction_code: code })).toBe(false);
  });

  it.each(['1', '6', null])('retains retry eligibility for payment operation %s', (code) => {
    expect(retry.handle({ ...failed, transaction_code: code })).toBe(true);
  });

  it('returns a client error for an unsupported token lifecycle payment', () => {
    const error = new UnsupportedTokenLifecyclePaymentError();

    expect(error).toBeInstanceOf(TransactionStateError);
    expect(guardErrorResult(error)).toEqual({
      type: 'json',
      status: 400,
      data: { message: error.message },
    });
  });
});
