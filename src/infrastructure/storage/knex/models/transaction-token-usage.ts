import type { Knex } from 'knex';
import { TOKEN_USAGE_STATUSES } from '../../../../domain/enums/transaction-status';
import type { TokenUsage } from '../../../../domain/storage-types';
import { tokenUsageFromRow } from './transaction-row';

export async function completedTokenUsage(
  transactions: Knex.QueryBuilder,
  tokenId: number,
): Promise<TokenUsage> {
  const row = await transactions
    .where('token_id', tokenId)
    .whereIn('status', [...TOKEN_USAGE_STATUSES])
    .count({ count: '*' })
    .sum({ total: 'amount_cents' })
    .first();

  return tokenUsageFromRow(row);
}
