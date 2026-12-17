import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe } from 'vitest';
import { DEFAULT_TABLES } from '../../../src/application/config';
import type { SispStorage } from '../../../src/core/contracts/storage';
import type { PayloadCipherKeys } from '../../../src/infrastructure/storage/knex/encryption';
import { KnexStorage } from '../../../src/infrastructure/storage/knex/knex-storage';
import { createPrismaStorage } from '../../../src/infrastructure/storage/prisma';
import { runStorageContract } from '../contract';
import { CONTRACT_APP_KEY } from '../contract/types';
import { postgresStoredJsonType } from '../json-type';
import { resolvePrismaCli } from '../prisma/cli';
import { whileRowLocked } from './row-lock';

const connectionString = process.env.SISP_TEST_POSTGRES_URL || undefined;
const tables = Object.values(DEFAULT_TABLES)
  .map((table) => `"${table}"`)
  .join(', ');

type Adapter = (keys: string | PayloadCipherKeys) => Promise<SispStorage>;
type Setup = (url: URL, schema: string, pool: Pool) => Promise<Adapter>;

function runPostgresAdapter(name: string, setup: Setup, cleanup?: () => void): void {
  describe.skipIf(connectionString === undefined)(name, () => {
    const schema = `sisp_contract_${randomBytes(8).toString('hex')}`;
    let admin: Pool | undefined;
    let pool: Pool;
    let create: Adapter;
    let created = false;

    beforeAll(async () => {
      const url = new URL(connectionString as string);
      admin = new Pool({ connectionString: url.href, max: 1 });
      await admin.query(`create schema "${schema}"`);
      created = true;
      pool = new Pool({ connectionString: url.href, max: 2, options: `-c search_path=${schema}` });
      create = await setup(url, schema, pool);
    }, 60_000);

    afterAll(async () => {
      try {
        await pool?.end();
        if (created) await admin?.query(`drop schema "${schema}" cascade`);
      } finally {
        await admin?.end();
        cleanup?.();
      }
    });

    runStorageContract(async () => {
      await pool.query(`truncate table ${tables} restart identity cascade`);
      return {
        storage: await create(CONTRACT_APP_KEY),
        withKeys: create,
        async overwrite(table, column, id, value) {
          await pool.query(`update "${table}" set "${column}" = $1 where id = $2`, [value, id]);
        },
        async storedJsonType(table, column, id) {
          return postgresStoredJsonType(
            async (sql, values) => (await pool.query(sql, values)).rows[0],
            table,
            column,
            id,
          );
        },
        whileRowLocked: (table, id, attempt) => whileRowLocked(pool, table, id, attempt),
      };
    });
  });
}

runPostgresAdapter('KnexStorage (postgres)', async (url, schema) => {
  url.searchParams.set('options', `-c search_path=${schema}`);
  const database = { client: 'pg' as const, connection: url.href, autoMigrate: true };
  const bootstrap = await KnexStorage.create(database, DEFAULT_TABLES, CONTRACT_APP_KEY);
  try {
    await bootstrap.migrate();
  } finally {
    await bootstrap.destroy();
  }

  return (keys) => KnexStorage.create({ ...database, autoMigrate: false }, DEFAULT_TABLES, keys);
});

let prismaDir: string | undefined;

runPostgresAdapter(
  'PrismaStorage (postgres)',
  async (url, schema) => {
    const cli = resolvePrismaCli(import.meta.url);
    if (cli === null) throw new Error('The PostgreSQL contract requires the Prisma CLI.');

    url.searchParams.set('schema', schema);
    prismaDir = mkdtempSync(join(process.cwd(), '.sisp-pg-prisma-contract-'));
    const schemaPath = join(prismaDir, 'schema.prisma');
    const clientPath = join(prismaDir, 'client');
    const shipped = readFileSync(
      fileURLToPath(new URL('../../../prisma/sisp.prisma', import.meta.url)),
      'utf8',
    );
    writeFileSync(
      schemaPath,
      shipped.replace(
        'provider = "prisma-client-js"',
        `provider = "prisma-client-js"\n  output = "${clientPath}"`,
      ),
    );

    const env = {
      ...process.env,
      DATABASE_URL: url.href,
      PRISMA_GENERATE_SKIP_AUTOINSTALL: 'true',
    };
    execFileSync(process.execPath, [cli, 'db', 'push', '--skip-generate', '--schema', schemaPath], {
      env,
    });
    execFileSync(process.execPath, [cli, 'generate', '--schema', schemaPath], { env });

    const { PrismaClient } = await import(pathToFileURL(join(clientPath, 'index.js')).href);
    return async (keys) => {
      const prisma = new PrismaClient({ datasourceUrl: url.href });
      await prisma.$connect();
      return createPrismaStorage(prisma, DEFAULT_TABLES, keys, { provider: 'postgresql' });
    };
  },
  () => {
    if (prismaDir) rmSync(prismaDir, { recursive: true, force: true });
  },
);
