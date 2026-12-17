import { expect, it } from 'vitest';
import {
  isSettledTransactionStatus,
  TransactionStatus,
} from '../../src/domain/enums/transaction-status';

it.each([
  [TransactionStatus.Completed, true],
  [TransactionStatus.Refunded, true],
  [TransactionStatus.Pending, false],
  [TransactionStatus.Failed, false],
  [TransactionStatus.Cancelled, false],
])('treats %s as settled: %s', (status, expected) => {
  expect(isSettledTransactionStatus(status)).toBe(expected);
});
