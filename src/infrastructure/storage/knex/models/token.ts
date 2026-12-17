import type { Knex } from 'knex';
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
import {
  TOKEN_TIMESTAMP_COLUMNS,
  tokenInsertValues,
  tokenRecordFromRow,
  tokenUpdateValues,
} from '../../token-row';
import { lockForUpdate } from '../locking';
import { mysqlTemporalField, nowIso } from '../records';
import { extractId } from './transaction-row';

export class Token implements TokenRepository {
  constructor(
    private readonly db: Knex,
    private readonly tables: SispTables,
  ) {}

  withConnection(connection: Knex): Token {
    return new Token(connection, this.tables);
  }

  async create(input: NewTokenRecord): Promise<TokenRecord> {
    const [id] = await this.table().insert(
      this.temporal({ ...tokenInsertValues(input, nowIso()) }, ['created_at']),
      ['id'],
    );

    return this.findOrFail(extractId(id));
  }

  async findById(id: number): Promise<TokenRecord | null> {
    return this.first(this.table().where('id', id));
  }

  async findByEnrollmentRequest(
    merchantRef: string,
    merchantSession: string,
  ): Promise<TokenRecord | null> {
    return this.first(
      this.table()
        .where('enrollment_merchant_ref', merchantRef)
        .where('enrollment_merchant_session', merchantSession),
    );
  }

  async findByCancellationRequest(
    merchantRef: string,
    merchantSession: string,
  ): Promise<TokenRecord | null> {
    return this.first(
      this.table()
        .where('cancellation_merchant_ref', merchantRef)
        .where('cancellation_merchant_session', merchantSession),
    );
  }

  async findActiveByHash(posId: string, hashes: readonly string[]): Promise<TokenRecord | null> {
    if (hashes.length === 0) {
      return null;
    }

    return this.first(
      this.table()
        .where('pos_id', posId)
        .where('status', TokenStatus.Active)
        .whereIn('token_hash', [...hashes]),
    );
  }

  async listByOwner(
    posId: string,
    ownerReference: string,
    options?: ListTokensOptions,
  ): Promise<TokenRecord[]> {
    const { limit, afterId } = tokenListWindow(options);
    const rows = await this.table()
      .where('pos_id', posId)
      .where('owner_reference', ownerReference)
      .where('id', '>', afterId)
      .orderBy('id', 'asc')
      .limit(limit);

    return rows.map((row: Record<string, unknown>) => tokenRecordFromRow(row));
  }

  async lockById(id: number): Promise<TokenRecord | null> {
    return this.first(lockForUpdate(this.db, this.table().where('id', id)));
  }

  async update(id: number, changes: TokenChanges): Promise<TokenRecord> {
    await this.table()
      .where('id', id)
      .update(this.temporal(tokenUpdateValues(changes, nowIso())));

    return this.findOrFail(id);
  }

  private temporal(
    values: Record<string, unknown>,
    extra: readonly string[] = [],
  ): Record<string, unknown> {
    for (const column of [...TOKEN_TIMESTAMP_COLUMNS, ...extra]) {
      if (column in values) {
        values[column] = mysqlTemporalField(this.db, values[column]);
      }
    }

    return values;
  }

  private async first(query: Knex.QueryBuilder): Promise<TokenRecord | null> {
    const row = await query.first();

    return row ? tokenRecordFromRow(row) : null;
  }

  private async findOrFail(id: number): Promise<TokenRecord> {
    const record = await this.findById(id);

    if (record === null) {
      throw new Error(`Token ${id} not found.`);
    }

    return record;
  }

  private table(): Knex.QueryBuilder {
    return this.db(this.tables.tokens);
  }
}
