import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, test } from 'vitest';
import { DEFAULT_TABLES } from '../../src/application/config';
import { createPrismaStorage } from '../../src/infrastructure/storage/prisma';
import { runStorageContract } from './contract';
import { CONTRACT_APP_KEY } from './contract/types';
import { sqliteStoredJsonType } from './json-type';
import { resolvePrismaCli } from './prisma/cli';

const schemaPath = fileURLToPath(new URL('./prisma/fixture.prisma', import.meta.url));
const sqlPath = fileURLToPath(new URL('./prisma/create-tables.sql', import.meta.url));
const prismaCli = resolvePrismaCli(import.meta.url);

const unverified =
  'PrismaStorage (sqlite) NOT VERIFIED: the Prisma CLI could not be resolved from this checkout, so the storage contract did not run';

if (prismaCli === null) {
  process.stderr.write(`${unverified}\n`);

  describe('PrismaStorage (sqlite)', () => {
    test(unverified, (context) => {
      context.skip(unverified);
    });
  });
} else {
  let clientDir = '';
  let dbDir = '';

  describe('PrismaStorage (sqlite)', () => {
    beforeAll(() => {
      clientDir = mkdtempSync(join(tmpdir(), 'sisp-prisma-client-'));
      dbDir = mkdtempSync(join(tmpdir(), 'sisp-prisma-contract-'));

      process.env.PRISMA_TEST_DATABASE_URL = `file:${join(dbDir, 'generate-placeholder.db')}`;
      process.env.PRISMA_TEST_CLIENT_OUTPUT = clientDir;

      execFileSync(process.execPath, [prismaCli, 'generate', '--schema', schemaPath], {
        stdio: 'pipe',
        env: { ...process.env },
      });
    }, 60_000);

    afterAll(() => {
      rmSync(clientDir, { recursive: true, force: true });
      rmSync(dbDir, { recursive: true, force: true });
    });

    runStorageContract(async () => {
      const dbPath = join(dbDir, `${process.hrtime.bigint()}.db`);
      const sql = readFileSync(sqlPath, 'utf8');
      const db = new Database(dbPath);

      db.exec(sql);
      db.close();

      process.env.PRISMA_TEST_DATABASE_URL = `file:${dbPath}`;

      const { PrismaClient } = await import(pathToFileURL(join(clientDir, 'index.js')).href);
      const prisma = new PrismaClient();

      await prisma.$connect();

      return {
        storage: createPrismaStorage(prisma, DEFAULT_TABLES, CONTRACT_APP_KEY, {
          provider: 'sqlite',
        }),
        async withKeys(keys) {
          const { PrismaClient: Client } = await import(
            pathToFileURL(join(clientDir, 'index.js')).href
          );
          const client = new Client();

          await client.$connect();

          return createPrismaStorage(client, DEFAULT_TABLES, keys, { provider: 'sqlite' });
        },
        async overwrite(table, column, id, value) {
          const writer = new Database(dbPath);

          try {
            writer.prepare(`update ${table} set ${column} = ? where id = ?`).run(value, id);
          } finally {
            writer.close();
          }
        },
        async storedJsonType(table, column, id) {
          const probe = new Database(dbPath, { readonly: true });

          try {
            return sqliteStoredJsonType(
              (sql, ...values) => probe.prepare(sql).get(...values) as Record<string, unknown>,
              table,
              column,
              id,
            );
          } finally {
            probe.close();
          }
        },
      };
    });
  });
}
