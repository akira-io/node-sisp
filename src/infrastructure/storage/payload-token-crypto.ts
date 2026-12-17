import type { TokenCrypto } from '../../core/contracts/storage';
import { looksLikeEnvelope, type PayloadCipher } from './knex/encryption';

export function payloadTokenCrypto(cipher: PayloadCipher): TokenCrypto {
  return Object.freeze({
    hasCurrentKey: () => cipher.hasCurrentKey(),
    seal: (token: string) => cipher.store(JSON.stringify(token)) as string,
    open: (envelope: string) => openToken(cipher, envelope),
    lookupKeys: () => cipher.tokenLookupKeys(),
  });
}

function openToken(cipher: PayloadCipher, envelope: string): string {
  if (!looksLikeEnvelope(envelope)) {
    throw new Error('The stored vinti4 token is not sealed.');
  }

  const token = cipher.read(envelope);

  if (typeof token !== 'string') {
    throw new Error('The sealed value does not hold a vinti4 token.');
  }

  return token;
}
