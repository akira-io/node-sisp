import { describe, expect, it } from 'vitest';
import { TokenStatus } from '../../../src/domain/enums/token-status';
import { tokenVaultFor } from '../../helpers/token-vault';
import { runTokenCancellationContract } from './token-cancellation';
import { activated, activation, CONTRACT_POS_ID, CONTRACT_TOKEN, newToken } from './token-fixtures';
import { runTokenKeysContract } from './token-keys';
import { runTokenListingContract } from './token-listing';
import { runTokenLocksContract } from './token-locks';
import { runTokenRekeyContract } from './token-rekey';
import { runTokenRequestPairsContract } from './token-request-pairs';
import { CONTRACT_APP_KEY, type GetContractSubject } from './types';

export function runTokensContract(getSubject: GetContractSubject): void {
  describe('tokens.create / find', () => {
    it('creates a pending enrollment with empty token columns', async () => {
      const { storage } = getSubject();

      const created = await storage.tokens.create(newToken('CREATE'));

      expect(created).toMatchObject({
        pos_id: CONTRACT_POS_ID,
        owner_reference: 'owner-CREATE',
        minimum_amount_cents: 15_050,
        status: TokenStatus.Pending,
        token: null,
        token_hash: null,
        description: null,
        pan_last4: null,
        max_transactions: null,
        max_amount_cents: null,
        limit_date: null,
        enrollment_merchant_ref: 'R-CREATE',
        enrollment_merchant_session: 'S-CREATE',
        cancellation_merchant_ref: null,
        cancellation_merchant_session: null,
        enrollment_message_id: null,
        cancellation_message_id: null,
        activated_at: null,
        cancelled_at: null,
      });
      expect(typeof created.id).toBe('number');
      expect(created.created_at).not.toBeNull();
      expect(await storage.tokens.findById(created.id)).toEqual(created);
      expect(await storage.tokens.findById(created.id + 1000)).toBeNull();
    });

    it('finds an enrollment only by its own ref and session', async () => {
      const { storage } = getSubject();
      const created = await storage.tokens.create(newToken('ENROL'));

      expect((await storage.tokens.findByEnrollmentRequest('R-ENROL', 'S-ENROL'))?.id).toBe(
        created.id,
      );
      expect(await storage.tokens.findByEnrollmentRequest('R-ENROL', 'S-OTHER')).toBeNull();
      expect(await storage.tokens.findByEnrollmentRequest('R-OTHER', 'S-ENROL')).toBeNull();
      expect(await storage.tokens.findByCancellationRequest('R-ENROL', 'S-ENROL')).toBeNull();
    });

    it('finds a cancellation only by its own ref and session', async () => {
      const { storage } = getSubject();
      const token = await activated(storage, 'CANCEL');

      await storage.tokens.update(token.id, {
        status: TokenStatus.Cancelling,
        cancellation_merchant_ref: 'R-CANCEL-7',
        cancellation_merchant_session: 'S-CANCEL-7',
      });

      expect((await storage.tokens.findByCancellationRequest('R-CANCEL-7', 'S-CANCEL-7'))?.id).toBe(
        token.id,
      );
      expect(await storage.tokens.findByCancellationRequest('R-CANCEL-7', 'S-OTHER')).toBeNull();
      expect(await storage.tokens.findByEnrollmentRequest('R-CANCEL-7', 'S-CANCEL-7')).toBeNull();
    });

    it('refuses a second enrollment with the same ref and session', async () => {
      const { storage } = getSubject();
      await storage.tokens.create(newToken('TWICE'));

      await expect(storage.tokens.create(newToken('TWICE'))).rejects.toThrow();
    });

    it('refuses a second cancellation with the same ref and session', async () => {
      const { storage } = getSubject();
      const cancellation = {
        status: TokenStatus.Cancelling,
        cancellation_merchant_ref: 'R-CANCEL-DUP',
        cancellation_merchant_session: 'S-CANCEL-DUP',
      };
      const first = await activated(storage, 'CANCEL-1');
      const second = await activated(storage, 'CANCEL-2', '223456789');

      await storage.tokens.update(first.id, cancellation);

      await expect(storage.tokens.update(second.id, cancellation)).rejects.toThrow();
      expect((await storage.tokens.findById(second.id))?.cancellation_merchant_ref).toBeNull();
    });

    it('refuses to store a token that is not sealed', async () => {
      const { storage } = getSubject();
      const created = await storage.tokens.create(newToken('PLAIN-1'));

      await expect(
        storage.tokens.create(newToken('PLAIN-2', { token: CONTRACT_TOKEN })),
      ).rejects.toThrow(/sealed/);
      await expect(storage.tokens.update(created.id, { token: CONTRACT_TOKEN })).rejects.toThrow(
        /sealed/,
      );
      expect(await storage.tokens.findByEnrollmentRequest('R-PLAIN-2', 'S-PLAIN-2')).toBeNull();
      expect((await storage.tokens.findById(created.id))?.token).toBeNull();
    });

    it('lists the tokens of one owner on one terminal in creation order', async () => {
      const { storage } = getSubject();
      const first = await storage.tokens.create(newToken('LIST-1', { owner_reference: 'alice' }));
      await storage.tokens.create(newToken('LIST-2', { owner_reference: 'bob' }));
      await storage.tokens.create(
        newToken('LIST-3', { owner_reference: 'alice', pos_id: '90052' }),
      );
      const second = await storage.tokens.create(newToken('LIST-4', { owner_reference: 'alice' }));

      const listed = await storage.tokens.listByOwner(CONTRACT_POS_ID, 'alice');

      expect(listed.map((token) => token.id)).toEqual([first.id, second.id]);
      expect(await storage.tokens.listByOwner(CONTRACT_POS_ID, 'carol')).toEqual([]);
    });
  });

  describe('tokens.update', () => {
    it('stores the activation columns and reads them back unchanged', async () => {
      const { storage } = getSubject();
      const token = await activated(storage, 'ACTIVATE');

      expect(token).toMatchObject({
        status: TokenStatus.Active,
        description: 'Cartao principal',
        pan_last4: '4321',
        max_transactions: 12,
        max_amount_cents: 150_050,
        limit_date: '2027-12-31',
        enrollment_message_id: '00000000000000000042',
      });
      expect(new Date(token.activated_at as string).toISOString()).toBe('2026-12-17T10:00:00.000Z');
      expect(await storage.tokens.findById(token.id)).toEqual(token);
    });

    it.each([
      '2027-01-01',
      '2026-12-31',
      '2028-02-29',
    ])('stores the limit date %s as the exact calendar string', async (limitDate) => {
      const subject = getSubject();
      const token = await activated(subject.storage, `DATE-${limitDate.slice(2, 4)}`);

      await subject.storage.tokens.update(token.id, { limit_date: limitDate });

      expect((await subject.storage.tokens.findById(token.id))?.limit_date).toBe(limitDate);

      await subject.overwrite('sisp_tokens', 'limit_date', token.id, limitDate);

      expect((await subject.storage.tokens.findById(token.id))?.limit_date).toBe(limitDate);
    });

    it('keeps the token sealed in the stored column', async () => {
      const { storage } = getSubject();
      const token = await activated(storage, 'SEALED');

      expect(token.token).toMatch(/^sisp\.v2:/);
      expect(JSON.stringify(token)).not.toContain(CONTRACT_TOKEN);
      expect(tokenVaultFor({ current: CONTRACT_APP_KEY }).open(token.token as string)).toBe(
        CONTRACT_TOKEN,
      );
    });

    it('rejects an unknown id', async () => {
      const { storage } = getSubject();

      await expect(
        storage.tokens.update(987_654, { status: TokenStatus.Failed }),
      ).rejects.toThrow();
    });
  });

  describe('tokens.findActiveByHash', () => {
    it('finds the active token of a terminal by any of the candidate hashes', async () => {
      const { storage } = getSubject();
      const token = await activated(storage, 'HASH');
      const hash = token.token_hash as string;

      expect((await storage.tokens.findActiveByHash(CONTRACT_POS_ID, [hash]))?.id).toBe(token.id);
      expect(
        (await storage.tokens.findActiveByHash(CONTRACT_POS_ID, ['f'.repeat(64), hash]))?.id,
      ).toBe(token.id);
      expect(await storage.tokens.findActiveByHash('90052', [hash])).toBeNull();
      expect(await storage.tokens.findActiveByHash(CONTRACT_POS_ID, [])).toBeNull();
    });

    it('ignores a token that is no longer active', async () => {
      const { storage } = getSubject();
      const token = await activated(storage, 'GONE');

      await storage.tokens.update(token.id, { status: TokenStatus.Cancelled });

      expect(
        await storage.tokens.findActiveByHash(CONTRACT_POS_ID, [token.token_hash as string]),
      ).toBeNull();
    });

    it('refuses the same token hash twice on one terminal but not across terminals', async () => {
      const { storage } = getSubject();
      await activated(storage, 'UNIQUE-1');
      const twin = await storage.tokens.create(newToken('UNIQUE-2'));
      const elsewhere = await storage.tokens.create(newToken('UNIQUE-3', { pos_id: '90052' }));

      await expect(storage.tokens.update(twin.id, activation(CONTRACT_TOKEN))).rejects.toThrow();
      await expect(
        storage.tokens.update(elsewhere.id, activation(CONTRACT_TOKEN)),
      ).resolves.toMatchObject({ status: TokenStatus.Active });
    });
  });

  runTokenCancellationContract(getSubject);
  runTokenLocksContract(getSubject);
  runTokenRekeyContract(getSubject);
  runTokenListingContract(getSubject);
  runTokenKeysContract(getSubject);
  runTokenRequestPairsContract(getSubject);
}
