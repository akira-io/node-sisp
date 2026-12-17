import type { SispTables } from '../../../../application/config';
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
import { tokenInsertValues, tokenUpdateValues } from '../../token-row';
import { DELEGATE_NAMES, delegate, type PrismaClientLike, rawExec } from '../client';
import { lockRowForUpdate } from '../locking';
import type { PrismaSqlProvider } from '../prisma-storage';
import { mapToken, tokenData } from '../token-mapping';

export function makeTokenRepository(
  client: PrismaClientLike,
  tables: SispTables,
  provider: PrismaSqlProvider,
): TokenRepository {
  const model = () => delegate(client, DELEGATE_NAMES.tokens);

  async function first(where: Record<string, unknown>): Promise<TokenRecord | null> {
    const row = await model().findFirst({ where });

    return row ? mapToken(row) : null;
  }

  return {
    async create(input: NewTokenRecord): Promise<TokenRecord> {
      const row = await model().create({ data: tokenData(tokenInsertValues(input, nowIso())) });

      return mapToken(row);
    },

    async findById(id: number): Promise<TokenRecord | null> {
      return first({ id: BigInt(id) });
    },

    async findByEnrollmentRequest(
      merchantRef: string,
      merchantSession: string,
    ): Promise<TokenRecord | null> {
      return first({
        enrollmentMerchantRef: merchantRef,
        enrollmentMerchantSession: merchantSession,
      });
    },

    async findByCancellationRequest(
      merchantRef: string,
      merchantSession: string,
    ): Promise<TokenRecord | null> {
      return first({
        cancellationMerchantRef: merchantRef,
        cancellationMerchantSession: merchantSession,
      });
    },

    async findActiveByHash(posId: string, hashes: readonly string[]): Promise<TokenRecord | null> {
      if (hashes.length === 0) {
        return null;
      }

      return first({ posId, status: TokenStatus.Active, tokenHash: { in: [...hashes] } });
    },

    async listByOwner(
      posId: string,
      ownerReference: string,
      options?: ListTokensOptions,
    ): Promise<TokenRecord[]> {
      const { limit, afterId } = tokenListWindow(options);
      const rows = await model().findMany({
        where: { posId, ownerReference, id: { gt: BigInt(afterId) } },
        orderBy: { id: 'asc' },
        take: limit,
      });

      return rows.map(mapToken);
    },

    async lockById(id: number): Promise<TokenRecord | null> {
      await lockRowForUpdate(rawExec(client), provider, tables.tokens, 'id', id);

      return first({ id: BigInt(id) });
    },

    async update(id: number, changes: TokenChanges): Promise<TokenRecord> {
      const row = await model().update({
        where: { id: BigInt(id) },
        data: tokenData(tokenUpdateValues(changes, nowIso())),
      });

      return mapToken(row);
    },
  };
}
