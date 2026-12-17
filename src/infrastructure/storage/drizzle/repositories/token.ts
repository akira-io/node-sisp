import type { SQL } from 'drizzle-orm';
import { and, eq, gt, inArray } from 'drizzle-orm';
import type { TokenRepository } from '../../../../core/contracts/storage';
import { TokenStatus } from '../../../../domain/enums/token-status';
import type { TokenRecord } from '../../../../domain/records';
import type {
  ListTokensOptions,
  NewTokenRecord,
  TokenChanges,
} from '../../../../domain/storage-types';
import { tokenListWindow } from '../../../../domain/token-list-window';
import { nowIso } from '../../knex/records';
import { tokenInsertValues, tokenRecordFromRow, tokenUpdateValues } from '../../token-row';
import type { DrizzleRow } from '../client';
import { normalizeRow } from '../mapping';
import type { RepositoryContext } from './context';
import { gateway } from './context';

export function makeTokenRepository(context: RepositoryContext): TokenRepository {
  const rows = () => gateway(context, 'tokens');

  function map(row: DrizzleRow): TokenRecord {
    return tokenRecordFromRow(normalizeRow('tokens', row));
  }

  async function first(condition: SQL | undefined): Promise<TokenRecord | null> {
    const row = await rows().first(condition);

    return row === null ? null : map(row);
  }

  async function findOrFail(id: number): Promise<TokenRecord> {
    const record = await first(eq(rows().column('id'), id));

    if (record === null) {
      throw new Error(`Token ${id} not found.`);
    }

    return record;
  }

  function byPair(refColumn: string, sessionColumn: string, ref: string, session: string) {
    const table = rows();

    return and(eq(table.column(refColumn), ref), eq(table.column(sessionColumn), session));
  }

  return {
    async create(input: NewTokenRecord): Promise<TokenRecord> {
      const id = await rows().insertReturningId(tokenInsertValues(input, nowIso()));

      return findOrFail(id);
    },

    async findById(id: number): Promise<TokenRecord | null> {
      return first(eq(rows().column('id'), id));
    },

    async findByEnrollmentRequest(
      merchantRef: string,
      merchantSession: string,
    ): Promise<TokenRecord | null> {
      return first(
        byPair(
          'enrollment_merchant_ref',
          'enrollment_merchant_session',
          merchantRef,
          merchantSession,
        ),
      );
    },

    async findByCancellationRequest(
      merchantRef: string,
      merchantSession: string,
    ): Promise<TokenRecord | null> {
      return first(
        byPair(
          'cancellation_merchant_ref',
          'cancellation_merchant_session',
          merchantRef,
          merchantSession,
        ),
      );
    },

    async findActiveByHash(posId: string, hashes: readonly string[]): Promise<TokenRecord | null> {
      if (hashes.length === 0) {
        return null;
      }

      const table = rows();

      return first(
        and(
          eq(table.column('pos_id'), posId),
          eq(table.column('status'), TokenStatus.Active),
          inArray(table.column('token_hash'), [...hashes]),
        ),
      );
    },

    async listByOwner(
      posId: string,
      ownerReference: string,
      options?: ListTokensOptions,
    ): Promise<TokenRecord[]> {
      const { limit, afterId } = tokenListWindow(options);
      const table = rows();
      const found = await table.all(
        and(
          eq(table.column('pos_id'), posId),
          eq(table.column('owner_reference'), ownerReference),
          gt(table.column('id'), afterId),
        ),
        { orderBy: [table.ascending('id')], limit },
      );

      return found.map(map);
    },

    async lockById(id: number): Promise<TokenRecord | null> {
      const table = rows();
      const row = await table.firstForUpdate(eq(table.column('id'), id));

      return row === null ? null : map(row);
    },

    async update(id: number, changes: TokenChanges): Promise<TokenRecord> {
      const table = rows();

      await table.update(eq(table.column('id'), id), tokenUpdateValues(changes, nowIso()));

      return findOrFail(id);
    },
  };
}
