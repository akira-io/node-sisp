import type { Knex } from 'knex';
import type { SispTables } from '../../../../application/config';
import type { TokenRequestPairRepository } from '../../../../core/contracts/storage';
import type { NewTokenRequestPair } from '../../../../domain/storage-types';
import { mysqlTimestamp, nowIso } from '../records';

export class TokenRequestPair implements TokenRequestPairRepository {
  constructor(
    private readonly db: Knex,
    private readonly tables: SispTables,
  ) {}

  withConnection(connection: Knex): TokenRequestPair {
    return new TokenRequestPair(connection, this.tables);
  }

  async claim(pair: NewTokenRequestPair): Promise<void> {
    await this.db(this.tables.tokenRequestPairs).insert({
      merchant_ref: pair.merchant_ref,
      merchant_session: pair.merchant_session,
      token_id: pair.token_id,
      created_at: mysqlTimestamp(this.db, nowIso()),
    });
  }
}
