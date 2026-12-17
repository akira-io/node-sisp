import knexFactory from 'knex';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import { runMigrations } from '../../../src/infrastructure/storage/knex/auto-migrate';
import { Token } from '../../../src/infrastructure/storage/knex/models/token';
import { activation, CONTRACT_POS_ID, CONTRACT_TOKEN, newToken } from '../contract/token-fixtures';

const url = process.env.SISP_TEST_MYSQL_URL;

describe.skipIf(url === undefined)('the tokens table on mysql', () => {
  let db: ReturnType<typeof knexFactory>;
  let tokens: Token;

  beforeAll(async () => {
    db = knexFactory({ client: 'mysql2', connection: url });

    await runMigrations(db, DEFAULT_TABLES);

    tokens = new Token(db, DEFAULT_TABLES);
  }, 60_000);

  afterAll(async () => {
    await db.destroy();
  });

  beforeEach(async () => {
    await db(DEFAULT_TABLES.tokens).delete();
  });

  it('keeps every token index within the MySQL identifier limit', async () => {
    const [indexes] = (await db.raw('show index from ??', [DEFAULT_TABLES.tokens])) as [
      { Key_name: string; Non_unique: number; Column_name: string }[],
    ];
    const uniques = new Set(
      indexes.filter((index) => index.Non_unique === 0).map((index) => index.Key_name),
    );

    expect(uniques.size).toBe(4);
    expect([...uniques].every((name) => name.length <= 64)).toBe(true);
  });

  it('round-trips an activated token with its cents, date and timestamps', async () => {
    const created = await tokens.create(newToken('MYSQL'));
    const token = await tokens.update(created.id, activation(CONTRACT_TOKEN));

    expect(token).toMatchObject({
      minimum_amount_cents: 15_050,
      max_amount_cents: 150_050,
      max_transactions: 12,
      limit_date: '2027-12-31',
      activated_at: '2026-12-17T10:00:00.000Z',
    });
    expect((await tokens.findActiveByHash(CONTRACT_POS_ID, [token.token_hash as string]))?.id).toBe(
      token.id,
    );
  });

  it('refuses the same token hash twice on one terminal', async () => {
    const first = await tokens.create(newToken('MYSQL-1'));
    const second = await tokens.create(newToken('MYSQL-2'));

    await tokens.update(first.id, activation(CONTRACT_TOKEN));

    await expect(tokens.update(second.id, activation(CONTRACT_TOKEN))).rejects.toThrow(
      /Duplicate entry/,
    );
  });
});
