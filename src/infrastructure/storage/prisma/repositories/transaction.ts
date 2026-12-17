import type { SispTables } from '../../../../application/config';
import type { TransactionRepository } from '../../../../core/contracts/storage';
import { TOKEN_USAGE_STATUSES } from '../../../../domain/enums/transaction-status';
import type { TransactionRecord } from '../../../../domain/records';
import type {
  ListTransactionsOptions,
  NewTransaction,
  TokenUsage,
  TransactionChanges,
} from '../../../../domain/storage-types';
import type { PayloadCipher } from '../../knex/encryption';
import {
  normalizeListLimit,
  normalizeListOffset,
  normalizeListOrder,
} from '../../knex/list-options';
import { currentLogSource } from '../../knex/log-context';
import { nowIso } from '../../knex/records';
import {
  DELEGATE_NAMES,
  delegate,
  type PrismaClientLike,
  type PrismaTransactionOptions,
  rawExec,
  runInTransaction,
} from '../client';
import { lockRowForUpdate } from '../locking';
import { mapTransaction, newTransactionToData } from '../mapping';
import type { PrismaSqlProvider } from '../prisma-storage';
import { pruneTransactionLogs } from './log-pruning';
import { computeDiff, normalizeChanges, toWriteData } from './transaction-changes';

export function makeTransactionRepository(
  client: PrismaClientLike,
  tables: SispTables,
  cipher: PayloadCipher,
  provider: PrismaSqlProvider,
  txOptions?: PrismaTransactionOptions,
): TransactionRepository {
  const model = () => delegate(client, DELEGATE_NAMES.transactions);
  const logs = () => delegate(client, DELEGATE_NAMES.transactionLogs);

  async function findById(id: number): Promise<TransactionRecord | null> {
    const row = await model().findFirst({ where: { id: BigInt(id) } });

    return row ? mapTransaction(row, cipher) : null;
  }

  async function findOrFail(id: number): Promise<TransactionRecord> {
    const record = await findById(id);

    if (record === null) {
      throw new Error(`Transaction ${id} not found.`);
    }

    return record;
  }

  async function findByIdForUpdate(id: number): Promise<TransactionRecord | null> {
    await lockRowForUpdate(rawExec(client), provider, tables.transactions, 'id', id);

    return findById(id);
  }

  async function findOrFailForUpdate(id: number): Promise<TransactionRecord> {
    const record = await findByIdForUpdate(id);

    if (record === null) {
      throw new Error(`Transaction ${id} not found.`);
    }

    return record;
  }

  async function appendLog(
    transactionId: number,
    diff: {
      changed: string[];
      oldValues: Record<string, unknown>;
      newValues: Record<string, unknown>;
    },
  ): Promise<void> {
    const timestamp = nowIso();

    await logs().create({
      data: {
        transactionId: BigInt(transactionId),
        source: currentLogSource(),
        changedAttributes: diff.changed,
        oldValues: diff.oldValues,
        newValues: diff.newValues,
        createdAt: new Date(timestamp),
        updatedAt: new Date(timestamp),
      },
    });

    await pruneTransactionLogs(client, tables, transactionId);
  }

  return {
    async create(data: NewTransaction): Promise<TransactionRecord> {
      const timestamp = nowIso();
      const row = await model().create({
        data: newTransactionToData(data, cipher, timestamp),
      });

      return mapTransaction(row, cipher);
    },

    findById,
    findByIdForUpdate,

    async findByRefAndSession(merchantRef, merchantSession): Promise<TransactionRecord | null> {
      const row = await model().findFirst({
        where: { merchantRef, merchantSession },
      });

      return row ? mapTransaction(row, cipher) : null;
    },

    async findByRefAndSessionForUpdate(merchantRef, merchantSession) {
      await lockRowForUpdate(rawExec(client), provider, tables.transactions, [
        { column: 'merchant_ref', value: merchantRef },
        { column: 'merchant_session', value: merchantSession },
      ]);
      const row = await model().findFirst({ where: { merchantRef, merchantSession } });

      return row ? mapTransaction(row, cipher) : null;
    },

    async findByRef(merchantRef): Promise<TransactionRecord | null> {
      const row = await model().findFirst({ where: { merchantRef } });

      return row ? mapTransaction(row, cipher) : null;
    },

    async findByGatewayTransactionId(transactionId): Promise<TransactionRecord | null> {
      const row = await model().findFirst({ where: { transactionId } });

      return row ? mapTransaction(row, cipher) : null;
    },

    async list(options: ListTransactionsOptions = {}): Promise<TransactionRecord[]> {
      const where: Record<string, unknown> = {};

      if (options.status) {
        where.status = options.status;
      }

      const rows = await model().findMany({
        where,
        orderBy: { id: normalizeListOrder(options.order ?? 'desc') },
        take: normalizeListLimit(options.limit),
        skip: normalizeListOffset(options.offset),
      });

      return rows.map((row) => mapTransaction(row, cipher));
    },

    async listPendingForReconciliation(cutoffIso, limit): Promise<TransactionRecord[]> {
      const rows = await model().findMany({
        where: {
          status: 'pending',
          createdAt: { lte: new Date(cutoffIso) },
        },
        orderBy: { createdAt: 'asc' },
        take: limit,
      });

      return rows.map((row) => mapTransaction(row, cipher));
    },

    async tokenUsage(tokenId: number): Promise<TokenUsage> {
      const usage = await model().aggregate({
        where: { tokenId: BigInt(tokenId), status: { in: [...TOKEN_USAGE_STATUSES] } },
        _count: { _all: true },
        _sum: { amountCents: true },
      });

      return {
        count: Number((usage._count as Record<string, unknown> | undefined)?._all ?? 0),
        totalCents: Number((usage._sum as Record<string, unknown> | undefined)?.amountCents ?? 0),
      };
    },

    async update(id: number, changes: TransactionChanges): Promise<TransactionRecord> {
      return runInTransaction(
        client,
        async (txc) => {
          const scoped = makeTransactionRepository(
            txc,
            tables,
            cipher,
            provider,
            txOptions,
          ) as unknown as {
            updateLocked: typeof updateLocked;
          };

          return scoped.updateLocked(id, changes);
        },
        txOptions,
      );
    },
    updateLocked,
  } as TransactionRepository & { updateLocked: typeof updateLocked };

  async function updateLocked(id: number, changes: TransactionChanges): Promise<TransactionRecord> {
    const current = await findOrFailForUpdate(id);
    const normalized = normalizeChanges(changes);
    const diff = computeDiff(current, normalized, cipher);

    if (diff.changed.length === 0) {
      return current;
    }

    await model().update({
      where: { id: BigInt(id) },
      data: { ...toWriteData(normalized, diff.changed, cipher), updatedAt: new Date(nowIso()) },
    });

    await appendLog(id, diff);

    return findOrFail(id);
  }
}
