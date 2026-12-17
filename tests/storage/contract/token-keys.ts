import { describe, expect, it } from 'vitest';
import { TokenVault } from '../../../src/application/tokens/token-vault';
import { deriveSispKey } from '../../../src/support/key-derivation';
import { findInObjectGraph } from '../../helpers/find-in-object-graph';
import { tokenVaultFor } from '../../helpers/token-vault';
import { CONTRACT_TOKEN } from './token-fixtures';
import { CONTRACT_APP_KEY, type GetContractSubject } from './types';

const NEXT_KEY = 'contract-token-next-key';
const STORAGE_GRAPH_DEPTH = 8;
const PORT_GRAPH_DEPTH = Number.POSITIVE_INFINITY;

export function runTokenKeysContract(getSubject: GetContractSubject): void {
  describe('tokenCrypto', () => {
    it('reports the derived lookup key of the key the adapter encrypts with', () => {
      const crypto = getSubject().storage.tokenCrypto();

      expect(crypto.hasCurrentKey()).toBe(true);
      expect(crypto.lookupKeys()).toEqual([deriveSispKey(CONTRACT_APP_KEY, 'token-lookup')]);
    });

    it('lets a token vault open and find a token sealed under the previous key', async () => {
      const subject = getSubject();
      const sealed = tokenVaultFor({ current: CONTRACT_APP_KEY }).seal(CONTRACT_TOKEN);
      const rotated = await subject.withKeys({ current: NEXT_KEY, previous: [CONTRACT_APP_KEY] });

      const vault = new TokenVault(rotated.tokenCrypto());

      expect(rotated.tokenCrypto().lookupKeys()).toEqual([
        deriveSispKey(NEXT_KEY, 'token-lookup'),
        deriveSispKey(CONTRACT_APP_KEY, 'token-lookup'),
      ]);
      expect(vault.open(sealed.ciphertext)).toBe(CONTRACT_TOKEN);
      expect(vault.lookupHashes(CONTRACT_TOKEN)).toContain(sealed.hash);
      expect(vault.seal(CONTRACT_TOKEN).hash).not.toBe(sealed.hash);
    });

    it('keeps the master keys out of the storage and its token port', async () => {
      const rotated = await getSubject().withKeys({
        current: NEXT_KEY,
        previous: [CONTRACT_APP_KEY],
      });

      const masterKeys = [NEXT_KEY, CONTRACT_APP_KEY];

      expect(findInObjectGraph(rotated, masterKeys, STORAGE_GRAPH_DEPTH)).toBeNull();
      expect(findInObjectGraph(rotated.tokenCrypto(), masterKeys, PORT_GRAPH_DEPTH)).toBeNull();
    });
  });
}
