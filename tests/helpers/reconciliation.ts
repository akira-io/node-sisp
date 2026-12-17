import { vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { requireKnex } from './knex';

export const fetchMock = vi.fn();

export function gatewayResponds(body: Record<string, unknown>, status = 200) {
  fetchMock.mockImplementation(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  );
}

export async function createReconcilingSisp(): Promise<Sisp> {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();

  return createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'app-key',
    transactionStatus: {
      portalId: 'portal-id',
      portalPassword: 'portal-pass',
      retryDelayMs: 0,
      reconciliationEnabled: true,
      reconcileAfterMinutes: 5,
    },
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });
}

export async function createUnconfiguredSisp(): Promise<Sisp> {
  return createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });
}

export async function createPendingTransaction(
  sisp: Sisp,
  merchantRef = 'R20260612100000',
  ageMinutes = 10,
) {
  const transaction = await sisp.models.transactions.create({
    merchantRef,
    merchantSession: `S-${merchantRef}`,
    amount: 1500,
  });

  const db = requireKnex(sisp);

  await db(sisp.config.tables.transactions)
    .where('id', transaction.id)
    .update({ created_at: new Date(Date.now() - ageMinutes * 60_000).toISOString() });

  return (await sisp.models.transactions.findById(transaction.id)) as NonNullable<
    Awaited<ReturnType<typeof sisp.models.transactions.findById>>
  >;
}
