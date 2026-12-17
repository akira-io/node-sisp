import type { TokenRequestPairRepository } from '../../../../core/contracts/storage';
import type { NewTokenRequestPair } from '../../../../domain/storage-types';
import { DELEGATE_NAMES, delegate, type PrismaClientLike } from '../client';

export function makeTokenRequestPairRepository(
  client: PrismaClientLike,
): TokenRequestPairRepository {
  return {
    async claim(pair: NewTokenRequestPair): Promise<void> {
      await delegate(client, DELEGATE_NAMES.tokenRequestPairs).create({
        data: {
          merchantRef: pair.merchant_ref,
          merchantSession: pair.merchant_session,
          tokenId: BigInt(pair.token_id),
          createdAt: new Date(),
        },
      });
    },
  };
}
