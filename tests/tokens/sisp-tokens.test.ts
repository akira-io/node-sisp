import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TokenStatus } from '../../src';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'sisp-tokens-app-key',
    baseUrl: 'https://shop.test',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });
});

afterEach(async () => {
  await sisp.destroy();
});

const otherMerchant = {
  posId: '70001',
  posAutCode: 'MERCHANT_TWO_CODE',
  sandbox: true,
  url: 'https://gateway.merchant-two.test',
};

function enrollForOtherMerchant(ownerReference: string, minimumAmountCents: number) {
  return sisp.storage.tokens.create({
    pos_id: otherMerchant.posId,
    owner_reference: ownerReference,
    minimum_amount_cents: minimumAmountCents,
    status: TokenStatus.Pending,
    enrollment_merchant_ref: `R${ownerReference}${minimumAmountCents}`,
    enrollment_merchant_session: `S${ownerReference}${minimumAmountCents}`,
  });
}

describe('sisp.tokens', () => {
  it('finds an enrolled token by id as a summary', async () => {
    await sisp.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: '25.00' });
    const [row] = await sisp.storage.tokens.listByOwner('90051', 'customer-42');

    expect(await sisp.tokens.find(row?.id as number)).toEqual({
      id: row?.id,
      ownerReference: 'customer-42',
      status: TokenStatus.Pending,
      description: null,
      panLast4: null,
      minimumAmount: 25,
      maxTransactions: null,
      maxAmount: null,
      limitDate: null,
      usedTransactions: 0,
      usedAmount: 0,
    });
  });

  it('returns null for an unknown id', async () => {
    expect(await sisp.tokens.find(999)).toBeNull();
  });

  it('hides tokens enrolled for another POS', async () => {
    await enrollForOtherMerchant('customer-42', 100);
    const [row] = await sisp.storage.tokens.listByOwner('70001', 'customer-42');

    expect(await sisp.tokens.find(row?.id as number)).toBeNull();
    expect(await sisp.forCredentials(otherMerchant).tokens.find(row?.id as number)).toMatchObject({
      ownerReference: 'customer-42',
    });
  });

  it('lists the tokens of an owner on the current POS only', async () => {
    await sisp.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: 1 });
    await sisp.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: 2 });
    await sisp.tokens.enroll({ ownerReference: 'customer-7', minimumAmount: 3 });
    await enrollForOtherMerchant('customer-42', 400);

    const summaries = await sisp.tokens.listByOwner('customer-42');

    expect(summaries.map((summary) => summary.minimumAmount).sort()).toEqual([1, 2]);
  });

  it('stores and looks up the owner reference without surrounding blanks', async () => {
    await sisp.tokens.enroll({ ownerReference: ' customer-42 ', minimumAmount: 1 });

    expect(await sisp.storage.tokens.listByOwner('90051', 'customer-42')).toHaveLength(1);
    expect(await sisp.tokens.listByOwner('customer-42')).toHaveLength(1);
    expect(await sisp.tokens.listByOwner('  customer-42\t')).toHaveLength(1);
  });

  it('pages the tokens of an owner with limit and afterId', async () => {
    for (const minimumAmount of [1, 2, 3]) {
      await sisp.tokens.enroll({ ownerReference: 'customer-42', minimumAmount });
    }

    const [first] = await sisp.tokens.listByOwner('customer-42', { limit: 1 });
    const rest = await sisp.tokens.listByOwner('customer-42', { afterId: first?.id });

    expect(first?.minimumAmount).toBe(1);
    expect(rest.map((summary) => summary.minimumAmount)).toEqual([2, 3]);
    await expect(sisp.tokens.listByOwner('customer-42', { limit: 501 })).rejects.toThrow(
      /between 1 and 500/,
    );
  });

  it('measures the owner reference length after trimming it', async () => {
    const ownerReference = 'x'.repeat(255);

    await sisp.tokens.enroll({ ownerReference: ` ${ownerReference} `, minimumAmount: 1 });

    expect(await sisp.tokens.listByOwner(ownerReference)).toHaveLength(1);
  });
});
