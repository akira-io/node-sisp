import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sisp } from '../../src';
import type { SispStorageTx, TransactionAttemptRepository } from '../../src/core/contracts/storage';
import type { PaymentRequest } from '../../src/domain/value-objects/payment-request';
import {
  createPaymentSisp,
  freezeCapeVerdeClock,
  tokenPayment,
} from '../helpers/stored-token-payment';
import { activeToken } from '../helpers/token-cancellation-callback';
import { ISSUED_TOKEN } from '../helpers/token-enrollment-callback';
import { retryRequest } from '../helpers/transaction-attempts';

let sisp: Sisp;
let received: PaymentRequest[];

function naiveAttempts(attempts: TransactionAttemptRepository): TransactionAttemptRepository {
  return new Proxy(attempts, {
    get(target, property, receiver) {
      if (property !== 'createForPayment') {
        return Reflect.get(target, property, receiver);
      }

      return (...[transaction, request, supersede]: Parameters<typeof target.createForPayment>) => {
        received.push(request);

        return target.createForPayment({ ...transaction, token_id: null }, request, supersede);
      };
    },
  });
}

function recordWhatTheAdapterReceives(): void {
  const storage = sisp.storage;
  const transaction = storage.transaction.bind(storage);

  storage.transaction = (work) =>
    transaction((tx) =>
      work(
        new Proxy(tx, {
          get: (target, property, receiver) =>
            property === 'transactionAttempts'
              ? naiveAttempts(target.transactionAttempts)
              : Reflect.get(target, property, receiver),
        }) as SispStorageTx,
      ),
    );
}

beforeEach(async () => {
  let sessions = 0;
  received = [];
  freezeCapeVerdeClock();
  ({ sisp } = await createPaymentSisp({
    generators: {
      merchantSession: () => `SNAIVE${String(++sessions).padStart(9, '0')}`,
      timeStamp: () => '2026-12-17 12:00:00',
    },
  }));
  recordWhatTheAdapterReceives();
});

afterEach(async () => {
  await sisp.destroy();
  vi.useRealTimers();
});

describe('an attempt adapter that stores exactly what it receives', () => {
  it('never receives the token or the request fingerprint of a stored token payment', async () => {
    const id = await activeToken(sisp);
    const { transaction } = await sisp.tokens.pay(tokenPayment(id));
    await sisp.models.transactions.update(transaction.id, { status: 'failed' });

    await sisp.handlers.handleRetryPayment(retryRequest(sisp.signedRetryUrl(transaction.id)));
    const attempts = await sisp.models.transactionAttempts.listByTransaction(transaction.id);

    expect(received).toHaveLength(2);
    expect(received.map(({ token, fingerprint }) => ({ token, fingerprint }))).toEqual([
      { token: '', fingerprint: '' },
      { token: '', fingerprint: '' },
    ]);
    expect(JSON.stringify(attempts)).not.toContain(ISSUED_TOKEN);
  });
});
