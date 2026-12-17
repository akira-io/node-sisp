import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { TokenEncryptionKeyMissingError } from '../../src';
import { SispError } from '../../src/domain/errors/exceptions';
import { PayloadCipher } from '../../src/infrastructure/storage/knex/encryption';
import { deriveSispKey } from '../../src/support/key-derivation';
import { tokenVaultFor } from '../helpers/token-vault';

const APP_KEY = 'token-vault-app-key';
const OLD_KEY = 'token-vault-old-key';
const TOKEN = '012345678';

function expectedHash(appKey: string, token: string): string {
  return createHmac('sha256', deriveSispKey(appKey, 'token-lookup')).update(token).digest('hex');
}

describe('TokenVault', () => {
  it('seals the token in a v2 envelope that opens back to the same digits', () => {
    const vault = tokenVaultFor({ current: APP_KEY });

    const sealed = vault.seal(TOKEN);

    expect(sealed.ciphertext).toMatch(/^sisp\.v2:[A-Za-z0-9_-]+:/);
    expect(sealed.ciphertext).not.toContain(TOKEN);
    expect(vault.open(sealed.ciphertext)).toBe(TOKEN);
  });

  it('never produces the same ciphertext twice for one token', () => {
    const vault = tokenVaultFor({ current: APP_KEY });

    expect(vault.seal(TOKEN).ciphertext).not.toBe(vault.seal(TOKEN).ciphertext);
  });

  it('hashes the trimmed token with a key derived for lookups', () => {
    const vault = tokenVaultFor({ current: APP_KEY });

    expect(vault.hash(` ${TOKEN} `)).toBe(expectedHash(APP_KEY, TOKEN));
    expect(vault.hash(TOKEN)).toMatch(/^[0-9a-f]{64}$/);
    expect(vault.seal(` ${TOKEN}\n`).hash).toBe(vault.hash(TOKEN));
    expect(vault.open(vault.seal(` ${TOKEN}\n`).ciphertext)).toBe(TOKEN);
  });

  it('does not reuse the payload encryption key for the lookup hash', () => {
    const payloadKey = deriveSispKey(APP_KEY, 'payload-encryption');

    expect(tokenVaultFor({ current: APP_KEY }).hash(TOKEN)).not.toBe(
      createHmac('sha256', payloadKey).update(TOKEN).digest('hex'),
    );
  });

  it('offers the hash under the current key first, then under every previous key', () => {
    const vault = tokenVaultFor({ current: APP_KEY, previous: [OLD_KEY] });

    expect(vault.lookupHashes(TOKEN)).toEqual([
      expectedHash(APP_KEY, TOKEN),
      expectedHash(OLD_KEY, TOKEN),
    ]);
    expect(vault.seal(TOKEN).hash).toBe(expectedHash(APP_KEY, TOKEN));
  });

  it('opens a token sealed under a previous key', () => {
    const sealed = tokenVaultFor({ current: OLD_KEY }).seal(TOKEN);

    expect(tokenVaultFor({ current: APP_KEY, previous: [OLD_KEY] }).open(sealed.ciphertext)).toBe(
      TOKEN,
    );
  });

  it('finds and opens a token activated under a key it holds only as previous', () => {
    const activated = tokenVaultFor({ current: APP_KEY, previous: [OLD_KEY] }).seal(TOKEN);
    const staged = tokenVaultFor({ current: OLD_KEY, previous: [APP_KEY] });

    expect(staged.lookupHashes(TOKEN)).toContain(activated.hash);
    expect(staged.open(activated.ciphertext)).toBe(TOKEN);
    expect(staged.seal(TOKEN).hash).toBe(expectedHash(OLD_KEY, TOKEN));
    expect(tokenVaultFor({ current: OLD_KEY }).lookupHashes(TOKEN)).not.toContain(activated.hash);
  });

  it('refuses to open a value that is not an envelope', () => {
    const vault = tokenVaultFor({ current: APP_KEY });

    expect(() => vault.open(TOKEN)).toThrow(/sealed/);
    expect(() => vault.open(JSON.stringify(TOKEN))).toThrow(/sealed/);
  });

  it('refuses to open an envelope whose body was tampered with', () => {
    const vault = tokenVaultFor({ current: APP_KEY });
    const parts = vault.seal(TOKEN).ciphertext.split(':');
    const body = Buffer.from(parts[4] as string, 'base64');

    body[0] = (body[0] as number) ^ 0x01;
    parts[4] = body.toString('base64');

    expect(() => vault.open(parts.join(':'))).toThrow(/decrypt/);
  });

  it('refuses to open an envelope sealed under a key it does not know', () => {
    const sealed = tokenVaultFor({ current: OLD_KEY }).seal(TOKEN).ciphertext;

    expect(() => tokenVaultFor({ current: APP_KEY }).open(sealed)).toThrow(
      /no configured key matches the key id/,
    );
  });

  it('refuses to open an envelope that does not carry a token', () => {
    const vault = tokenVaultFor({ current: APP_KEY });
    const sealedObject = new PayloadCipher(APP_KEY).store({ token: TOKEN }) as string;

    expect(() => vault.open(sealedObject)).toThrow(/token/);
  });

  it('refuses a blank token', () => {
    const vault = tokenVaultFor({ current: APP_KEY });

    expect(() => vault.seal('   ')).toThrow(/blank/);
    expect(() => vault.hash('')).toThrow(/blank/);
  });

  it.each([
    { current: null },
    { current: '' },
    { current: null, previous: [OLD_KEY] },
  ])('refuses every operation without a current appKey (%o)', (keys) => {
    const vault = tokenVaultFor(keys);
    const sealed = tokenVaultFor({ current: OLD_KEY }).seal(TOKEN).ciphertext;

    expect(() => vault.seal(TOKEN)).toThrow(TokenEncryptionKeyMissingError);
    expect(() => vault.open(sealed)).toThrow(TokenEncryptionKeyMissingError);
    expect(() => vault.hash(TOKEN)).toThrow(TokenEncryptionKeyMissingError);
    expect(() => vault.lookupHashes(TOKEN)).toThrow(TokenEncryptionKeyMissingError);
    expect(() => vault.assertCurrentKey()).toThrow(TokenEncryptionKeyMissingError);
  });

  it('names the storage encryption key in the missing key error', () => {
    const failure = () => tokenVaultFor({ current: null }).assertCurrentKey();

    expect(failure).toThrow(/storage/);
    expect(failure).not.toThrow(/appKey/);
  });

  it('accepts a vault that holds a current appKey', () => {
    expect(() => tokenVaultFor({ current: APP_KEY }).assertCurrentKey()).not.toThrow();
  });

  it('reports the missing key as a SISP error', () => {
    const error = new TokenEncryptionKeyMissingError();

    expect(error).toBeInstanceOf(SispError);
    expect(error.message).toMatch(/storage/);
  });
});
