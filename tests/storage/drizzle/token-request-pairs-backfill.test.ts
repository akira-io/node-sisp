import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import type { SispStorage } from '../../../src/core/contracts/storage';
import { TokenStatus } from '../../../src/domain/enums/token-status';
import { createDrizzleStorage } from '../../../src/infrastructure/storage/drizzle';
import { newToken } from '../contract/token-fixtures';
import { CONTRACT_APP_KEY } from '../contract/types';

let sqlite: Database.Database;
let storage: SispStorage;

function pairs(): string[] {
  return (
    sqlite
      .prepare(
        `select merchant_ref, merchant_session, token_id from ${DEFAULT_TABLES.tokenRequestPairs} order by merchant_ref`,
      )
      .all() as { merchant_ref: string; merchant_session: string; token_id: number }[]
  ).map((row) => `${row.merchant_ref}/${row.merchant_session}#${row.token_id}`);
}

async function cancellingToken(tag: string): Promise<number> {
  const token = await storage.tokens.create(newToken(tag));

  await storage.tokens.update(token.id, {
    status: TokenStatus.Cancelling,
    cancellation_merchant_ref: `RC-${tag}`,
    cancellation_merchant_session: `SC-${tag}`,
  });

  return token.id;
}

beforeEach(async () => {
  sqlite = new Database(':memory:');
  storage = createDrizzleStorage(drizzle(sqlite), DEFAULT_TABLES, CONTRACT_APP_KEY, {
    dialect: 'sqlite',
    autoMigrate: true,
  });
  await storage.migrate?.();
});

afterEach(() => {
  sqlite.close();
});

describe('DrizzleStorage.migrate and the token request pairs table', () => {
  it('claims the pairs of the existing tokens when it creates the table', async () => {
    const id = await cancellingToken('BEFORE');
    sqlite.exec(`drop table ${DEFAULT_TABLES.tokenRequestPairs}`);

    await storage.migrate?.();

    expect(pairs()).toEqual([`R-BEFORE/S-BEFORE#${id}`, `RC-BEFORE/SC-BEFORE#${id}`]);
  });

  it('claims the pairs missing from an existing table on every run', async () => {
    const id = await cancellingToken('LATER');

    await storage.migrate?.();
    await storage.migrate?.();

    expect(pairs()).toEqual([`R-LATER/S-LATER#${id}`, `RC-LATER/SC-LATER#${id}`]);
  });
});
