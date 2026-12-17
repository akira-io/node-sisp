import { createHmac } from 'node:crypto';
import { TokenEncryptionKeyMissingError } from '../../domain/errors/exceptions';
import {
  looksLikeEnvelope,
  PayloadCipher,
  type PayloadCipherKeys,
} from '../../infrastructure/storage/knex/encryption';
import { deriveSispKey } from '../../support/key-derivation';

export interface SealedToken {
  ciphertext: string;
  hash: string;
}

export class TokenVault {
  private readonly cipher: PayloadCipher;
  private readonly lookupKeys: readonly Buffer[];
  private readonly hasCurrentKey: boolean;

  constructor(keys: PayloadCipherKeys) {
    const current = keys.current === '' ? null : keys.current;
    const previous = (keys.previous ?? []).filter((key) => key !== '');

    this.hasCurrentKey = current !== null;
    this.cipher = new PayloadCipher({ current, previous });
    this.lookupKeys = (current === null ? previous : [current, ...previous]).map((key) =>
      deriveSispKey(key, 'token-lookup'),
    );
  }

  seal(token: string): SealedToken {
    const digits = this.normalize(token);

    return {
      ciphertext: this.cipher.store(JSON.stringify(digits)) as string,
      hash: lookupHash(this.currentLookupKey(), digits),
    };
  }

  open(ciphertext: string): string {
    this.assertCurrentKey();

    if (!looksLikeEnvelope(ciphertext)) {
      throw new Error('The stored vinti4 token is not sealed.');
    }

    const token = this.cipher.read(ciphertext);

    if (typeof token !== 'string') {
      throw new Error('The sealed value does not hold a vinti4 token.');
    }

    return token;
  }

  hash(token: string): string {
    return lookupHash(this.currentLookupKey(), this.normalize(token));
  }

  lookupHashes(token: string): string[] {
    const digits = this.normalize(token);

    return [...new Set(this.lookupKeys.map((key) => lookupHash(key, digits)))];
  }

  private assertCurrentKey(): void {
    if (!this.hasCurrentKey) {
      throw new TokenEncryptionKeyMissingError();
    }
  }

  private currentLookupKey(): Buffer {
    this.assertCurrentKey();

    const [key] = this.lookupKeys;

    if (key === undefined) {
      throw new TokenEncryptionKeyMissingError();
    }

    return key;
  }

  private normalize(token: string): string {
    this.assertCurrentKey();

    const digits = token.trim();

    if (digits === '') {
      throw new Error('A vinti4 token cannot be blank.');
    }

    return digits;
  }
}

function lookupHash(key: Buffer, token: string): string {
  return createHmac('sha256', key).update(token, 'utf8').digest('hex');
}
