import { describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import type { SispStorageTx } from '../../../src/core/contracts/storage';
import { TokenStatus } from '../../../src/domain/enums/token-status';
import { whileRowLocked, whileUnitHolds } from './lock-probe';
import { newToken } from './token-fixtures';
import type { GetContractSubject } from './types';

const NO_ROW_LOCKS = 'this dialect does not take row locks';

export function runTokenLocksContract(getSubject: GetContractSubject): void {
  describe('tokens.lockById', () => {
    it('returns the row inside a transaction and null for an unknown id', async () => {
      const { storage } = getSubject();
      const token = await storage.tokens.create(newToken('LOCK'));

      const [locked, missing] = await storage.transaction(async (unit) => [
        await unit.tokens.lockById(token.id),
        await unit.tokens.lockById(token.id + 1000),
      ]);

      expect(locked).toEqual(token);
      expect(missing).toBeNull();
    });

    it('sees its own writes and rolls them back with the transaction', async () => {
      const { storage } = getSubject();
      const token = await storage.tokens.create(newToken('ROLLBACK'));

      await expect(
        storage.transaction(async (unit) => {
          await unit.tokens.lockById(token.id);
          await unit.tokens.update(token.id, { status: TokenStatus.Failed });

          expect((await unit.tokens.findById(token.id))?.status).toBe(TokenStatus.Failed);

          throw new Error('roll back');
        }),
      ).rejects.toThrow('roll back');

      expect((await storage.tokens.findById(token.id))?.status).toBe(TokenStatus.Pending);
    });

    it('waits while another transaction holds the row', async (context) => {
      const { storage, lockProbe } = getSubject();

      if (!lockProbe) {
        return context.skip(NO_ROW_LOCKS);
      }

      const token = await storage.tokens.create(newToken('LOCK-WAIT'));

      const { waitedOnLock, result } = await whileRowLocked(
        lockProbe,
        DEFAULT_TABLES.tokens,
        token.id,
        () => storage.transaction((unit) => unit.tokens.lockById(token.id)),
      );

      expect(waitedOnLock).toBe(true);
      expect(result?.id).toBe(token.id);
    });

    it('holds the row against itself until its transaction ends', async (context) => {
      const { storage, lockProbe } = getSubject();

      if (!lockProbe) {
        return context.skip(NO_ROW_LOCKS);
      }

      const token = await storage.tokens.create(newToken('LOCK-SELF'));
      const lock = (unit: SispStorageTx) => unit.tokens.lockById(token.id);

      const { waitedOnLock, result } = await whileUnitHolds(
        storage,
        lockProbe,
        DEFAULT_TABLES.tokens,
        lock,
        () => storage.transaction(lock),
      );

      expect(waitedOnLock).toBe(true);
      expect(result?.id).toBe(token.id);
    });
  });
}
