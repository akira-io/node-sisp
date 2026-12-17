import type { Knex } from 'knex';
import type { SispTables } from '../../../../application/config';
import type { RateLimitHit } from '../../../../domain/storage-types';
import { mysqlTimestamp, nowIso } from '../records';

export type { RateLimitHit } from '../../../../domain/storage-types';

interface RateLimitRow {
  id: number;
  hits: number;
  limit: number;
  window_seconds: number;
  reset_at: string | Date;
  is_blocked: boolean | number;
  blocked_until: string | Date | null;
}

export class RateLimit {
  constructor(
    private readonly db: Knex,
    private readonly tables: SispTables,
  ) {}

  withConnection(connection: Knex): RateLimit {
    return new RateLimit(connection, this.tables);
  }

  async hit(params: RateLimitHit): Promise<boolean> {
    return this.db.transaction(async (trx) => {
      const row = await this.findOrCreate(trx, params);
      const resetRow = await this.resetIfExpired(trx, row, params);

      if (this.isCurrentlyBlocked(resetRow)) {
        return true;
      }

      const hits = resetRow.hits + 1;

      await trx(this.tables.rateLimits)
        .where('id', resetRow.id)
        .update({
          hits,
          updated_at: mysqlTimestamp(this.db, nowIso()),
        });

      if (hits > params.limit) {
        await this.block(trx, resetRow.id, params.windowSeconds);

        return true;
      }

      return false;
    });
  }

  private async findOrCreate(trx: Knex.Transaction, params: RateLimitHit): Promise<RateLimitRow> {
    const filter = {
      identifier: params.identifier,
      limit_type: params.limitType,
      context: params.context ?? '',
    };

    const mysql = ['mysql', 'mysql2'].includes(String(trx.client.config.client));
    if (!mysql) {
      const existing = await trx(this.tables.rateLimits).where(filter).forUpdate().first();
      if (existing) {
        return existing as RateLimitRow;
      }
    }

    const timestamp = mysqlTimestamp(this.db, nowIso());

    const insertion = trx(this.tables.rateLimits)
      .insert({
        ...filter,
        hits: 0,
        limit: params.limit,
        window_seconds: params.windowSeconds,
        reset_at: mysqlTimestamp(this.db, futureIso(params.windowSeconds)),
        is_blocked: false,
        created_at: timestamp,
        updated_at: timestamp,
      })
      .onConflict(['identifier', 'limit_type', 'context']);

    if (mysql) {
      await insertion.merge({ id: trx.ref('id') });
    } else {
      await insertion.ignore();
    }

    const created = await trx(this.tables.rateLimits).where(filter).forUpdate().first();

    if (created === undefined) {
      throw new Error(
        `Rate limit row for ${params.limitType}:${params.identifier} could not be read or created.`,
      );
    }

    return created as RateLimitRow;
  }

  private async resetIfExpired(
    trx: Knex.Transaction,
    row: RateLimitRow,
    params: RateLimitHit,
  ): Promise<RateLimitRow> {
    if (new Date(row.reset_at).getTime() > Date.now()) {
      return row;
    }

    const reset = {
      hits: 0,
      reset_at: mysqlTimestamp(this.db, futureIso(params.windowSeconds)),
      is_blocked: false,
      blocked_until: null,
    };

    await trx(this.tables.rateLimits)
      .where('id', row.id)
      .update({ ...reset, updated_at: mysqlTimestamp(this.db, nowIso()) });

    return { ...row, ...reset };
  }

  private isCurrentlyBlocked(row: RateLimitRow): boolean {
    if (!row.is_blocked) {
      return false;
    }

    return row.blocked_until === null || new Date(row.blocked_until).getTime() > Date.now();
  }

  private async block(trx: Knex.Transaction, id: number, windowSeconds: number): Promise<void> {
    await trx(this.tables.rateLimits)
      .where('id', id)
      .update({
        is_blocked: true,
        blocked_until: mysqlTimestamp(this.db, futureIso(windowSeconds)),
        updated_at: mysqlTimestamp(this.db, nowIso()),
      });
  }
}

function futureIso(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}
