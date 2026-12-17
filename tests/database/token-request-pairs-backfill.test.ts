import { randomBytes } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES, type SispTables } from '../../src/application/config';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { createKnexInstance } from '../../src/infrastructure/storage/knex/create-knex';
import { createTokenRequestPairsTable } from '../../src/infrastructure/storage/knex/migrations/create-token-request-pairs-table';
import { createTokensTable } from '../../src/infrastructure/storage/knex/migrations/create-tokens-table';
import { TokenRequestPair } from '../../src/infrastructure/storage/knex/models/token-request-pair';
import { isUniqueConstraintError } from '../../src/support/database-errors';

interface Dialect {
  name: string;
  connect(): Promise<Knex> | Knex;
}

const DIALECTS: Dialect[] = [
  {
    name: 'sqlite',
    connect: () =>
      createKnexInstance({ client: 'better-sqlite3', connection: { filename: ':memory:' } }),
  },
  ...(process.env.SISP_TEST_POSTGRES_URL
    ? [
        {
          name: 'postgres',
          connect: () =>
            knexFactory({ client: 'pg', connection: process.env.SISP_TEST_POSTGRES_URL }),
        },
      ]
    : []),
  ...(process.env.SISP_TEST_MYSQL_URL
    ? [
        {
          name: 'mysql',
          connect: () =>
            knexFactory({ client: 'mysql2', connection: process.env.SISP_TEST_MYSQL_URL }),
        },
      ]
    : []),
];

function isolatedTables(): SispTables {
  const suffix = randomBytes(4).toString('hex');

  return {
    ...DEFAULT_TABLES,
    tokens: `b189_tokens_${suffix}`,
    tokenRequestPairs: `b189_pairs_${suffix}`,
  };
}

function tokenRow(tag: string, cancellation: [string, string] | null = null) {
  return {
    pos_id: '90051',
    owner_reference: `owner-${tag}`,
    minimum_amount_cents: 100,
    status: cancellation === null ? TokenStatus.Pending : TokenStatus.Cancelling,
    enrollment_merchant_ref: `RE-${tag}`,
    enrollment_merchant_session: `SE-${tag}`,
    cancellation_merchant_ref: cancellation?.[0] ?? null,
    cancellation_merchant_session: cancellation?.[1] ?? null,
  };
}

describe.each(DIALECTS)('0013_create_token_request_pairs_table on $name', ({ connect }) => {
  let db: Knex;
  let tables: SispTables;

  async function insertToken(row: ReturnType<typeof tokenRow>): Promise<number> {
    await db(tables.tokens).insert(row);
    const stored = await db(tables.tokens)
      .where('enrollment_merchant_ref', row.enrollment_merchant_ref)
      .first('id');

    return Number(stored.id);
  }

  async function claimedPairs(): Promise<{ pair: string; token_id: number }[]> {
    const rows = await db(tables.tokenRequestPairs)
      .select('merchant_ref', 'merchant_session', 'token_id')
      .orderBy(['merchant_ref', 'merchant_session']);

    return rows.map((row) => ({
      pair: `${row.merchant_ref}/${row.merchant_session}`,
      token_id: Number(row.token_id),
    }));
  }

  beforeEach(async () => {
    db = await connect();
    tables = isolatedTables();
    await createTokensTable(db, tables);
  }, 60_000);

  afterEach(async () => {
    await db.schema.dropTableIfExists(tables.tokenRequestPairs);
    await db.schema.dropTableIfExists(tables.tokens);
    await db.destroy();
  });

  it('claims the enrollment and cancellation pairs of every existing token', async () => {
    const pending = await insertToken(tokenRow('PENDING'));
    const cancelling = await insertToken(
      tokenRow('CANCELLING', ['RC-CANCELLING', 'SC-CANCELLING']),
    );

    await createTokenRequestPairsTable(db, tables);

    expect(await claimedPairs()).toEqual([
      { pair: 'RC-CANCELLING/SC-CANCELLING', token_id: cancelling },
      { pair: 'RE-CANCELLING/SE-CANCELLING', token_id: cancelling },
      { pair: 'RE-PENDING/SE-PENDING', token_id: pending },
    ]);
  });

  it('claims once a pair that is already the enrollment of one token and the cancellation of another', async () => {
    const enrolled = await insertToken(tokenRow('SHARED'));
    await insertToken(tokenRow('OTHER', ['RE-SHARED', 'SE-SHARED']));

    await createTokenRequestPairsTable(db, tables);

    expect((await claimedPairs()).filter((row) => row.pair === 'RE-SHARED/SE-SHARED')).toEqual([
      { pair: 'RE-SHARED/SE-SHARED', token_id: enrolled },
    ]);
  });

  it('runs again without claiming a pair twice', async () => {
    await insertToken(tokenRow('AGAIN', ['RC-AGAIN', 'SC-AGAIN']));
    await createTokenRequestPairsTable(db, tables);

    await createTokenRequestPairsTable(db, tables);

    expect(await claimedPairs()).toHaveLength(2);
  });

  it('refuses a new claim of a backfilled pair', async () => {
    const id = await insertToken(tokenRow('TAKEN'));
    await createTokenRequestPairsTable(db, tables);

    const claim = new TokenRequestPair(db, tables).claim({
      merchant_ref: 'RE-TAKEN',
      merchant_session: 'SE-TAKEN',
      token_id: id,
    });

    await expect(claim).rejects.toSatisfy(isUniqueConstraintError);
  });
});
