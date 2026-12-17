import { vi } from 'vitest';
import type { Sisp } from '../../src/application/sisp';
import { signedCallback } from '../pipelines/callback-pipeline-harness';
import { settledTransaction } from './side-effect-sisp';

export const reversalRef = 'R20260612100000';
export const reversalSession = 'S20260612100000';

export async function completedPayment(sisp: Sisp) {
  const transaction = await settledTransaction(sisp, reversalRef, reversalSession);
  await sisp.handleCallback(signedCallback());

  return transaction;
}

export async function preparedTotalRefund(sisp: Sisp) {
  const transaction = await completedPayment(sisp);
  const current = await sisp.models.transactions.findById(transaction.id);

  if (current === null) throw new Error('transaction missing');

  return sisp.refund(current).full().reason('customer_request').process();
}

export function totalReversal(overrides: Record<string, unknown> = {}, omitted: string[] = []) {
  return signedCallback(
    {
      messageType: '10',
      transactionCode: '4',
      merchantResp: '',
      merchantRespMessageID: 'REV-MSG-0001',
      merchantRespTimeStamp: '2026-06-13 09:00:00',
      ...overrides,
    },
    omitted,
  );
}

export function listenToSettlement(sisp: Sisp) {
  const events = {
    refunded: vi.fn(),
    completed: vi.fn(),
    failed: vi.fn(),
    pending: vi.fn(),
    verified: vi.fn(),
    rejected: vi.fn(),
  };
  sisp.on('transaction:refunded', events.refunded);
  sisp.on('payment:completed', events.completed);
  sisp.on('payment:failed', events.failed);
  sisp.on('payment:pending', events.pending);
  sisp.on('callback:verified', events.verified);
  sisp.on('callback:rejected', events.rejected);

  return events;
}

export function refundEntriesOf(payload: unknown): Array<Record<string, unknown>> {
  return (payload as { refunds: Array<Record<string, unknown>> }).refunds;
}
