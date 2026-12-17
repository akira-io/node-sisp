import { describe, expect, it } from 'vitest';
import { TokenVault } from '../../src/application/tokens/token-vault';
import { PayloadCipher } from '../../src/infrastructure/storage/knex/encryption';
import { payloadTokenCrypto } from '../../src/infrastructure/storage/payload-token-crypto';
import { deriveSispKey } from '../../src/support/key-derivation';

const APP_KEY = 'payload-token-crypto-key';
const TOKEN = '123456789';

describe('payloadTokenCrypto lookup keys', () => {
  it('hands out copies, so mutating one does not change the next lookup', () => {
    const crypto = payloadTokenCrypto(new PayloadCipher({ current: APP_KEY }));
    const vault = new TokenVault(crypto);
    const before = vault.lookupHashes(TOKEN);

    for (const key of crypto.lookupKeys()) {
      key.fill(0);
    }

    expect(crypto.lookupKeys()).toEqual([deriveSispKey(APP_KEY, 'token-lookup')]);
    expect(vault.lookupHashes(TOKEN)).toEqual(before);
  });
});
