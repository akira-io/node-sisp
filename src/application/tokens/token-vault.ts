import type { TokenCrypto } from '../../core/contracts/storage';
import { TokenEncryptionKeyMissingError } from '../../domain/errors/exceptions';
import { tokenLookupHash } from '../../support/token-lookup-hash';

export interface SealedToken {
  ciphertext: string;
  hash: string;
}

export class TokenVault {
  constructor(private readonly crypto: TokenCrypto) {}

  seal(token: string): SealedToken {
    const digits = this.normalize(token);

    return {
      ciphertext: this.crypto.seal(digits),
      hash: tokenLookupHash(this.currentLookupKey(), digits),
    };
  }

  open(ciphertext: string): string {
    this.assertCurrentKey();

    return this.crypto.open(ciphertext);
  }

  hash(token: string): string {
    return tokenLookupHash(this.currentLookupKey(), this.normalize(token));
  }

  lookupHashes(token: string): string[] {
    const digits = this.normalize(token);

    return [...new Set(this.crypto.lookupKeys().map((key) => tokenLookupHash(key, digits)))];
  }

  assertCurrentKey(): void {
    if (!this.crypto.hasCurrentKey()) {
      throw new TokenEncryptionKeyMissingError();
    }
  }

  private currentLookupKey(): Buffer {
    this.assertCurrentKey();

    const [key] = this.crypto.lookupKeys();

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
