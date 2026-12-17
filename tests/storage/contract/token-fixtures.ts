import { TokenVault } from '../../../src/application/tokens/token-vault';
import type { SispStorage } from '../../../src/core/contracts/storage';
import { TokenStatus } from '../../../src/domain/enums/token-status';
import type { NewTokenRecord, TokenChanges } from '../../../src/domain/storage-types';
import { toCents } from '../../../src/support/sisp-amount';
import { CONTRACT_APP_KEY } from './types';

export const CONTRACT_TOKEN = '123456789';
export const CONTRACT_POS_ID = '90051';

export function newToken(tag: string, overrides: Partial<NewTokenRecord> = {}): NewTokenRecord {
  return {
    pos_id: CONTRACT_POS_ID,
    owner_reference: `owner-${tag}`,
    minimum_amount_cents: toCents(150.5),
    status: TokenStatus.Pending,
    enrollment_merchant_ref: `R-${tag}`,
    enrollment_merchant_session: `S-${tag}`,
    ...overrides,
  };
}

export function activation(token: string, overrides: TokenChanges = {}): TokenChanges {
  const sealed = new TokenVault({ current: CONTRACT_APP_KEY }).seal(token);

  return {
    status: TokenStatus.Active,
    token: sealed.ciphertext,
    token_hash: sealed.hash,
    description: 'Cartao principal',
    pan_last4: '4321',
    max_transactions: 12,
    max_amount_cents: toCents(1500.5),
    limit_date: '2027-12-31',
    enrollment_message_id: '00000000000000000042',
    activated_at: '2026-12-17T10:00:00.000Z',
    ...overrides,
  };
}

export async function activated(storage: SispStorage, tag: string, token = CONTRACT_TOKEN) {
  const created = await storage.tokens.create(newToken(tag));

  return storage.tokens.update(created.id, activation(token));
}
