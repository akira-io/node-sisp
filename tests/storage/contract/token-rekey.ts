import { describe, expect, it } from 'vitest';
import { ENCRYPTED_COLUMNS } from '../../../src/core/contracts/maintenance';
import { tokenVaultFor } from '../../helpers/token-vault';
import { activated, CONTRACT_POS_ID, CONTRACT_TOKEN } from './token-fixtures';
import { CONTRACT_APP_KEY, type GetContractSubject } from './types';

const ROTATION_KEY = 'contract-token-rotation-key';

function tokenColumns() {
  const entry = ENCRYPTED_COLUMNS.find((candidate) => candidate.table === 'tokens');

  if (entry === undefined) {
    throw new Error('ENCRYPTED_COLUMNS does not declare the tokens table.');
  }

  return entry.columns;
}

export function runTokenRekeyContract(getSubject: GetContractSubject): void {
  describe('maintenance.reencryptBatch over the tokens table', () => {
    it('re-seals the token under the new key and recomputes its lookup hash', async () => {
      const subject = getSubject();
      const token = await activated(subject.storage, 'REKEY');
      const rotate = await subject.withKeys({
        current: ROTATION_KEY,
        previous: [CONTRACT_APP_KEY],
      });

      const result = await rotate.maintenance.reencryptBatch({
        table: 'tokens',
        columns: tokenColumns(),
        afterId: token.id - 1,
        limit: 1,
      });

      expect(result).toMatchObject({ processed: 1, rewritten: 1, unreadable: 0 });

      const after = await rotate.tokens.findById(token.id);
      const vault = tokenVaultFor({ current: ROTATION_KEY, previous: [CONTRACT_APP_KEY] });

      expect(after?.token).toMatch(/^sisp\.v2:/);
      expect(after?.token).not.toBe(token.token);
      expect(after?.token_hash).not.toBe(token.token_hash);
      expect(after?.token_hash).toBe(tokenVaultFor({ current: ROTATION_KEY }).hash(CONTRACT_TOKEN));
      expect(tokenVaultFor({ current: ROTATION_KEY }).open(after?.token as string)).toBe(
        CONTRACT_TOKEN,
      );
      expect(
        (await rotate.tokens.findActiveByHash(CONTRACT_POS_ID, vault.lookupHashes(CONTRACT_TOKEN)))
          ?.id,
      ).toBe(token.id);
    });

    it('finds the token by the new key alone once the old key is retired', async () => {
      const subject = getSubject();
      const token = await activated(subject.storage, 'RETIRE');
      const rotate = await subject.withKeys({
        current: ROTATION_KEY,
        previous: [CONTRACT_APP_KEY],
      });

      await rotate.maintenance.reencryptBatch({
        table: 'tokens',
        columns: tokenColumns(),
        afterId: token.id - 1,
        limit: 1,
      });

      const retired = tokenVaultFor({ current: ROTATION_KEY });

      expect(
        (
          await rotate.tokens.findActiveByHash(
            CONTRACT_POS_ID,
            retired.lookupHashes(CONTRACT_TOKEN),
          )
        )?.id,
      ).toBe(token.id);
    });

    it('leaves a row without a lookup hash without one', async () => {
      const subject = getSubject();
      const active = await activated(subject.storage, 'NOHASH');
      const cleared = await subject.storage.tokens.update(active.id, { token_hash: null });
      const rotate = await subject.withKeys({
        current: ROTATION_KEY,
        previous: [CONTRACT_APP_KEY],
      });

      const result = await rotate.maintenance.reencryptBatch({
        table: 'tokens',
        columns: tokenColumns(),
        afterId: cleared.id - 1,
        limit: 1,
      });

      expect(result).toMatchObject({ rewritten: 1 });
      expect((await rotate.tokens.findById(cleared.id))?.token_hash).toBeNull();
    });
  });
}
