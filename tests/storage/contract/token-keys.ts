import { describe, expect, it } from 'vitest';
import { TokenVault } from '../../../src/application/tokens/token-vault';
import { CONTRACT_TOKEN } from './token-fixtures';
import { CONTRACT_APP_KEY, type GetContractSubject } from './types';

const NEXT_KEY = 'contract-token-next-key';

export function runTokenKeysContract(getSubject: GetContractSubject): void {
  describe('encryptionKeys', () => {
    it('reports the keys the adapter encrypts with', () => {
      const { storage } = getSubject();

      expect(storage.encryptionKeys()).toEqual({ current: CONTRACT_APP_KEY, previous: [] });
    });

    it('lets a token vault open and find a token sealed under the previous key', async () => {
      const subject = getSubject();
      const sealed = new TokenVault({ current: CONTRACT_APP_KEY }).seal(CONTRACT_TOKEN);
      const rotated = await subject.withKeys({ current: NEXT_KEY, previous: [CONTRACT_APP_KEY] });

      const vault = new TokenVault(rotated.encryptionKeys());

      expect(rotated.encryptionKeys()).toEqual({ current: NEXT_KEY, previous: [CONTRACT_APP_KEY] });
      expect(vault.open(sealed.ciphertext)).toBe(CONTRACT_TOKEN);
      expect(vault.lookupHashes(CONTRACT_TOKEN)).toContain(sealed.hash);
      expect(vault.seal(CONTRACT_TOKEN).hash).not.toBe(sealed.hash);
    });
  });
}
