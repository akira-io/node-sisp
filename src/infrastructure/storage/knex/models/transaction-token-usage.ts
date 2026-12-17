import type { Knex } from 'knex';
import type { TokenUsage } from '../../../../domain/storage-types';
import { tokenUsageFromRow } from './transaction-row';

export async function completedTokenUsage(
  transactions: Knex.QueryBuilder,
  tokenId: number,
): Promise<TokenUsage> {
  const row = await transactions
    .where('token_id', tokenId)
    .where('status', 'completed')
    .count({ count: '*' })
    .sum({ total: 'amount_cents' })
    .first();

  return tokenUsageFromRow(row);
}
