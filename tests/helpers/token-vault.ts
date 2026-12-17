import { TokenVault } from '../../src/application/tokens/token-vault';
import {
  PayloadCipher,
  type PayloadCipherKeys,
} from '../../src/infrastructure/storage/knex/encryption';
import { payloadTokenCrypto } from '../../src/infrastructure/storage/payload-token-crypto';

export function tokenVaultFor(keys: PayloadCipherKeys): TokenVault {
  return new TokenVault(payloadTokenCrypto(new PayloadCipher(keys)));
}
