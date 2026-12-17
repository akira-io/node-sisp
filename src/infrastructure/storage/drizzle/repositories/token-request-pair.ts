import type { TokenRequestPairRepository } from '../../../../core/contracts/storage';
import type { NewTokenRequestPair } from '../../../../domain/storage-types';
import { nowIso } from '../../knex/records';
import type { RepositoryContext } from './context';
import { gateway } from './context';

export function makeTokenRequestPairRepository(
  context: RepositoryContext,
): TokenRequestPairRepository {
  return {
    async claim(pair: NewTokenRequestPair): Promise<void> {
      await gateway(context, 'tokenRequestPairs').insert({
        merchant_ref: pair.merchant_ref,
        merchant_session: pair.merchant_session,
        token_id: pair.token_id,
        created_at: nowIso(),
      });
    },
  };
}
