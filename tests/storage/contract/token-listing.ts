import { describe, expect, it } from 'vitest';
import type { SispStorage } from '../../../src/core/contracts/storage';
import { SispError } from '../../../src/domain/errors/exceptions';
import { CONTRACT_POS_ID, newToken } from './token-fixtures';
import type { GetContractSubject } from './types';

async function enrollMany(storage: SispStorage, owner: string, count: number): Promise<number[]> {
  const ids: number[] = [];

  for (let index = 0; index < count; index++) {
    const created = await storage.tokens.create(
      newToken(`${owner}-${index}`, { owner_reference: owner }),
    );

    ids.push(created.id);
  }

  return ids;
}

export function runTokenListingContract(getSubject: GetContractSubject): void {
  describe('tokens.listByOwner paging', () => {
    it('returns at most one hundred tokens by default, in id order', async () => {
      const { storage } = getSubject();
      const ids = await enrollMany(storage, 'PGD', 101);

      expect(
        (await storage.tokens.listByOwner(CONTRACT_POS_ID, 'PGD')).map(({ id }) => id),
      ).toEqual(ids.slice(0, 100));
    });

    it('walks the tokens with limit and afterId', async () => {
      const { storage } = getSubject();
      const ids = await enrollMany(storage, 'PGC', 5);

      const first = await storage.tokens.listByOwner(CONTRACT_POS_ID, 'PGC', { limit: 2 });
      const second = await storage.tokens.listByOwner(CONTRACT_POS_ID, 'PGC', {
        limit: 2,
        afterId: first[1]?.id,
      });
      const last = await storage.tokens.listByOwner(CONTRACT_POS_ID, 'PGC', {
        limit: 2,
        afterId: second[1]?.id,
      });

      expect([...first, ...second, ...last].map(({ id }) => id)).toEqual(ids);
      expect(last).toHaveLength(1);
    });

    it('accepts the maximum limit of five hundred', async () => {
      const { storage } = getSubject();

      expect(await storage.tokens.listByOwner(CONTRACT_POS_ID, 'PGN', { limit: 500 })).toEqual([]);
    });

    it.each([
      [{ limit: 501 }],
      [{ limit: 0 }],
      [{ limit: 1.5 }],
      [{ afterId: -1 }],
      [{ afterId: 0.5 }],
    ])('refuses %o', async (options) => {
      const { storage } = getSubject();

      await expect(storage.tokens.listByOwner(CONTRACT_POS_ID, 'PGN', options)).rejects.toThrow(
        SispError,
      );
    });
  });
}
