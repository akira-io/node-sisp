# Storage Adapters

The persistence layer sits behind `SispStorage`, an ORM-neutral port defined in `src/core/contracts/storage.ts`. It describes twelve repositories plus a `transaction()` unit-of-work, an optional `migrate?()`, and `destroy()`. No engine types leak through the port.

This port is for consumers who want the package's own tables (`sisp_transactions` and friends). If you already own transaction tables and want none of these repositories, see [Stateless Mode](13-stateless-mode.md) instead.

## Default adapter: knex

When you pass a `database` config to `createSisp`, the package builds a `KnexStorage` instance internally:

```ts
const sisp = await createSisp({
  posId: process.env.SISP_POS_ID,
  posAutCode: process.env.SISP_POS_AUT_CODE,
  database: {
    client: 'pg',
    connection: process.env.DATABASE_URL,
  },
});
```

`KnexStorage` can run migrations at startup. `database.autoMigrate` defaults to the value of `sandbox`, so it is normally off in production. Run the [migration command](01-installation.md#migrations) before deployment. The core bundle (`@akira-io/sisp`) never imports `knex` at the type level either, and it loads the adapter itself through a dynamic import taken only when no `storage` is injected. A consumer that brings its own adapter runs with `knex` absent from `node_modules` and never evaluates the adapter. For raw queries, import `knexOf` from the `@akira-io/sisp/knex` subpath:

```ts
import { knexOf } from '@akira-io/sisp/knex';

const db = knexOf(sisp);
await db(sisp.config.tables.transactions).where('status', 'pending');
```

> Note: `knexOf(sisp)` reads the handle off `sisp.storage` and returns `undefined` when that storage is not knex-backed; use the repositories via `sisp.models` / `sisp.storage` instead.

`@akira-io/sisp/knex` also re-exports `createKnexInstance`, `runMigrations`, `MIGRATIONS_TABLE`, `PayloadCipher`, and `runWithLogSource`, all moved off the main entry so importing them is the explicit signal that you are in stateful, knex-backed mode.

## Prisma adapter

`PrismaStorage` is shipped at the `@akira-io/sisp/prisma` subpath. The core bundle (`@akira-io/sisp`) never imports `@prisma/client`; the dependency is optional and only loaded when you import the subpath yourself.

### Quick start

**1. Install the peer:**

```bash
npm install @prisma/client
```

**2. Copy the reference schema into your project:**

The package ships a complete Prisma schema covering all ten `sisp_*` tables. Use the bundled CLI command to copy it:

```bash
# Copy the full schema (datasource + generator + models) to ./prisma/sisp.prisma
npx @akira-io/sisp prisma

# Write to a custom path
npx @akira-io/sisp prisma --out src/prisma/sisp.prisma

# If your schema.prisma already declares a datasource and generator, copy only the
# model blocks and append them to your existing file
npx @akira-io/sisp prisma --models-only --print >> prisma/schema.prisma

# Print to stdout without writing a file (for inspection or piping)
npx @akira-io/sisp prisma --print

# Replace an existing file
npx @akira-io/sisp prisma --force
```

Alternatively, copy the file manually from `node_modules/@akira-io/sisp/prisma/sisp.prisma`.

The shipped schema declares the same unique constraints and indexes as the knex migrations: `merchant_ref` on transactions, `merchant_session`, `(merchant_ref, merchant_session)` and `(transaction_id, attempt_number)` on attempts, plus the secondary indexes callbacks and reconciliation rely on. Keep them when you merge the models into your own schema; the callback pipeline resolves a callback to one attempt by that pair, and the retry logic depends on the unique violation to detect identifier collisions.

**3. Migrate:**

```bash
npx prisma migrate dev --name sisp-tables
```

The package does not run migrations for the Prisma path. Running `prisma migrate` (or `prisma db push` in development) is your responsibility.

**4. Inject the adapter:**

```ts
import { PrismaClient } from '@prisma/client';
import { createSisp } from '@akira-io/sisp';
import { createPrismaStorage } from '@akira-io/sisp/prisma';

const prisma = new PrismaClient();

const sisp = await createSisp({
  posId: process.env.SISP_POS_ID,
  posAutCode: process.env.SISP_POS_AUT_CODE,
  appKey: process.env.SISP_APP_KEY,
  storage: createPrismaStorage(prisma, undefined, process.env.SISP_APP_KEY, {
    provider: 'postgresql',
  }),
});
```

Pass `undefined` as the `tables` argument to use the default table names (`sisp_transactions`, `sisp_transaction_items`, etc.). To rename tables, pass a `SispTables` object instead.

### `createPrismaStorage` signature

```ts
function createPrismaStorage(
  prisma: PrismaClientLike,
  tables: SispTables | undefined,
  appKey: string | null,
  options: {
    provider: 'postgresql' | 'mysql' | 'sqlite';
    transactionOptions?: { maxWait?: number; timeout?: number; isolationLevel?: string };
  },
): SispStorage
```

### The `transactionOptions` option

Every interactive transaction the adapter opens - the callback pipeline, `storage.transaction()`, `transactions.update` and `rateLimits.hit` - is given `{ maxWait: 5000, timeout: 20000 }` instead of Prisma's 5 second default. The callback pipeline holds two row locks and writes four rows, so a database under load can exceed 5 seconds and abort a transaction that was about to commit; knex has no equivalent cap, and the default restores parity between the two adapters. Override `transactionOptions` to raise or lower it. The cost of the higher ceiling is that a transaction holding the `FOR UPDATE` lock on a hot row - the rate limit row of one identifier, for instance - can hold it four times longer before the database gives up on it.

### The `provider` option

The `provider` value controls how the adapter issues row-level locks:

| Provider | Locking |
|----------|---------|
| `postgresql` | `SELECT ... FOR UPDATE` via `prisma.$queryRawUnsafe` |
| `mysql` | `SELECT ... FOR UPDATE` via `prisma.$queryRawUnsafe` |
| `sqlite` | No-op - SQLite serializes writes at the connection level |

The same locking behavior applies to the knex adapter: `pg` and `mysql2` use `FOR UPDATE`, `better-sqlite3` no-ops.

### JSON columns

`sisp_transaction_items.metadata` and the three value columns of `sisp_transaction_logs` hold a JSON document, not a string of JSON. Both adapters write a value the column stores as a document - the Prisma adapter passes the structure itself, knex passes the serialized form the `json` column parses on the way in - so `metadata->>'key'` works in Postgres. Rows written by an earlier version of the Prisma adapter stored the document as an encoded string; reads still parse those, so no backfill is required, but queries that reach into the column will not see them until they are rewritten.

`sisp_request_metadata.custom_metadata` is declared `Json` but holds AES-256-GCM ciphertext, not a queryable document. Read it through the adapter, which decrypts it; JSON operators against that column match nothing.

## Drizzle adapter

`DrizzleStorage` is shipped at the `@akira-io/sisp/drizzle` subpath. The core bundle never imports `drizzle-orm`; the dependency is optional and only loaded when you import the subpath yourself.

### Quick start

**1. Install the peer:**

```bash
npm install drizzle-orm
```

**2. Build the storage over your existing Drizzle database and migrate:**

```ts
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { createSisp } from '@akira-io/sisp';
import { createDrizzleStorage } from '@akira-io/sisp/drizzle';

const db = drizzle(new Pool({ connectionString: process.env.DATABASE_URL }));

const storage = createDrizzleStorage(db, undefined, process.env.SISP_APP_KEY, {
  dialect: 'postgresql',
  autoMigrate: true,
});

await storage.migrate();

const sisp = await createSisp({
  posId: process.env.SISP_POS_ID,
  posAutCode: process.env.SISP_POS_AUT_CODE,
  appKey: process.env.SISP_APP_KEY,
  storage,
});
```

`createSisp` only calls `migrate()` for the storage it builds itself from a `database` config. An injected storage is yours to migrate, so call `storage.migrate()` before the first payment, or manage the schema with Drizzle Kit and leave `autoMigrate` off.

Pass `undefined` as the `tables` argument to use the default table names. `dialect` is one of `postgresql`, `mysql` or `sqlite` and must match the driver the Drizzle instance was built with; it decides row locking, conflict handling and how timestamps are bound.

### `createDrizzleStorage` signature

```ts
function createDrizzleStorage(
  db: DrizzleDatabase,
  tables: SispTables | undefined,
  appKey: string | null,
  options: {
    dialect: 'postgresql' | 'mysql' | 'sqlite';
    schema?: SispDrizzleSchema;
    autoMigrate?: boolean;
  },
): SispStorage
```

### Tables and migrations

The adapter builds its own Drizzle table definitions from one canonical specification, so the three dialects cannot drift apart. Import them when you want to query the `sisp_*` tables with your own Drizzle code:

```ts
import { sispDrizzleSchema } from '@akira-io/sisp/drizzle';

const schema = sispDrizzleSchema('postgresql', sisp.config.tables);

await db.select().from(schema.transactions).where(eq(schema.transactions.status, 'pending'));
```

`migrate()` creates every table, foreign key, unique constraint and index from that same specification, and runs only when `autoMigrate: true`. It emits `CREATE TABLE IF NOT EXISTS`, so repeating it on a database it created is a no-op.

It never alters an existing table. Because of that, it checks after the create pass that every table carries every column the adapter writes, and throws naming the table when one does not. A schema created by an older release, which lacks `sisp_transactions.pos_id` or `sisp_payment_intents.request_hash`, is therefore refused at startup rather than failing later on the first payment; upgrade it through the knex migrations or your own Drizzle Kit migration first.

`migrate()` takes no migration lock, unlike the knex path, which serializes on a Postgres advisory lock. Two processes calling it concurrently against the same Postgres database can race on `CREATE TABLE IF NOT EXISTS`. Run it once at deploy time rather than on every replica's boot.

To manage the schema with Drizzle Kit instead, leave `autoMigrate` off and generate migrations from the exported definitions; the DDL the adapter would emit is available through `createSispTablesSql(tables, dialect)` if you prefer to inspect or apply it yourself.

Index names follow the knex convention, `<table>_<columns>_index`, so a database created by either path recognises the other's indexes. MySQL rejects identifiers past 64 characters, so on that dialect only, a longer name is shortened with a deterministic suffix.

### Row locking and transactions

`findByIdForUpdate` and `findByRefAndSessionForUpdate` take `FOR UPDATE` on `postgresql` and `mysql`, and no-op on `sqlite`, matching the knex and Prisma adapters.

`storage.transaction()` delegates to Drizzle's own `transaction()` on `postgresql` and `mysql`, where the driver hands the unit of work its own connection. A database handle that exposes no `transaction()` is refused rather than silently run without one. Nested calls run inline on the open transaction rather than opening a savepoint, as they do on the Prisma adapter.

`sqlite` has no connection to scope a transaction to: `drizzle-orm/better-sqlite3` runs its native transaction synchronously and would commit before an asynchronous unit of work had finished, so the adapter issues `BEGIN`, `COMMIT` and `ROLLBACK` itself over the one handle. Because that handle is shared, every statement the adapter runs on `sqlite` is serialized behind any open unit of work. Without that, a second concurrent transaction would fail on a nested `BEGIN`, and a write issued outside the unit of work would be swallowed by its `ROLLBACK`. Serializing costs nothing that `better-sqlite3` was not already paying, since it is synchronous and single-writer; it does mean the `sqlite` dialect gives you no write concurrency, which is a reason to prefer `postgresql` under load.

That serialization has no ceiling. A unit of work whose callback never settles, because it awaits a request that never returns, holds every other `sqlite` statement in the process behind it, with no timeout to break the wait. The Prisma adapter caps the equivalent at 20 seconds through `transactionOptions`; this adapter has no such cap yet. Keep work inside `storage.transaction()` to database calls, and do the network calls outside it.

`destroy()` is a no-op. The Drizzle handle and its pool are yours; close them yourself when the process shuts down.

### Verified dialects

The shared storage contract runs Knex, Prisma and Drizzle on **SQLite and PostgreSQL**. Set `SISP_TEST_POSTGRES_URL` to a disposable database whose test user can create schemas. The PostgreSQL suites isolate their data in temporary schemas and initialize them with Knex migrations, the shipped Prisma schema, or Drizzle’s generated DDL. CI sets the URL; without it, the PostgreSQL cases are skipped.

MySQL runs targeted suites against a real `mysql:8` service rather than the whole contract suite. They need `SISP_TEST_MYSQL_URL`, which CI sets. The cases cover the Drizzle rekey pass, concurrent rate-limit hits in Drizzle and knex, knex's strict-mode checkout, callback record, and metadata retention writes, and the `0013` backfill of `sisp_token_request_pairs`. Everything else on that dialect, including the three divergent code paths (insert without `RETURNING`, `ON DUPLICATE KEY UPDATE`, `longtext` payload columns), is covered by parity tests and by a fake driver. Treat the rest as unverified until [#107](https://github.com/akira-io/node-sisp/issues/107) closes for it.

## Token storage

Vinti4 tokens live in `sisp_tokens`. The knex migration is `0011_create_tokens_table`, and the Prisma schema carries the `SispToken` model; run the migration or regenerate the schema before enrolling. Every `merchantRef`/`merchantSession` pair a token enrollment or cancellation signs is also claimed in `sisp_token_request_pairs` (knex migration `0013_create_token_request_pairs_table`, Prisma model `SispTokenRequestPair`): `id`, `merchant_ref` and `merchant_session` (`varchar(15)`, not null), `token_id` (`bigint`, not null, the `sisp_tokens` row that signed the pair) and a nullable `created_at`, with one unique index on `(merchant_ref, merchant_session)`. Knex and Drizzle name it `sisp_token_request_pairs_merchant_ref_merchant_session_unique` (shortened on MySQL when a custom table name makes it longer than 64 characters); a schema migrated by Prisma names it `sisp_token_request_pairs_merchant_ref_merchant_session_key`. As with `token_id` on transactions, there is no foreign key. The two unique indexes of `sisp_tokens` only keep enrollment pairs apart from each other and the latest cancellation pairs apart from each other; this table keeps every pair apart from every other, including the pairs of earlier cancellations that `sisp_tokens` no longer holds. `limit_date` is a `varchar(10)` holding the `yyyy-MM-dd` text SISP sent, not a `date`, so no driver time zone can shift it by a day.

On MySQL with the default collation, `owner_reference` compares without regard to case or accents: `listByOwner('Customer-42')` also returns the tokens of `customer-42`. Use a binary collation on the column, or normalise the reference before enrolling, when those must stay apart.

The migrations have no `down` step. Going back to a release without `sisp_tokens` support leaves the table in place, and running `sisp rotate-key` with that older release re-encrypts every other table but not `sisp_tokens.token`; run `rotate-key` again with this release before retiring the old key. A custom adapter implements the `tokens` repository and `tokenCrypto()`. Its `listByOwner(posId, ownerReference, options?)` returns rows in id order after `options.afterId` (default `0`), at most `options.limit` of them (default 100, at most 500); `tokenListWindow` is not exported, so validate the same bounds and throw for anything outside them. Its `transactionAttempts.createForPayment(transaction, paymentRequest)` receives a request the package has already cleaned: a stored token payment arrives with an empty `token` and an empty `fingerprint`, and a request signed with a raw token arrives with an empty `fingerprint`, so an adapter that stores `paymentRequestToFormFields(paymentRequest)` as it is never writes the token or the fingerprint that hashes it. The bundled adapters also drop those empty fields from the attempt payload. Its `transactions.create` must store `NewTransaction.tokenId` as `token_id`: when the created row comes back with another `token_id`, `sisp.tokens.pay` throws `SispError` and the storage transaction rolls back, so no stored token payment is ever saved without its link to the token. Its `transactions.tokenUsage(tokenId)` returns `{ count, totalCents }` for the transactions whose `token_id` is `tokenId` and whose status is `completed` or `refunded`: how many there are and the sum of their `amount_cents`. A refunded payment keeps counting, so a refund never frees room locally that SISP may still count. Pending, failed and cancelled payments are left out, and a token with no completed or refunded payment answers `{ count: 0, totalCents: 0 }`. When `tokenCrypto().hasCurrentKey()` is `false`, `sisp.tokens.enroll` and `sisp.tokens.cancel` fail with `TokenEncryptionKeyMissingError`. A custom adapter also implements `tokenRequestPairs.claim({ merchant_ref, merchant_session, token_id })`, which inserts one row into `sisp_token_request_pairs` and must fail with the driver's unique violation when the pair is already there. `tokens.enroll` calls it inside `storage.transaction` right after `tokens.create`, and `tokens.cancel` inside the transaction that locks the token, before `tokens.update`. Both also still read `sisp_tokens` first (`findByCancellationRequest` for an enrollment, `findByEnrollmentRequest` for a cancellation) and draw a new pair on a hit, which covers pairs written without a claim, for example by an instance of an older release during a rolling deploy; both retry with new identifiers on a unique violation, so the adapter must surface that violation as the driver error, not swallow it, and must roll the `sisp_tokens` write back with the claim. Its `update` must also set `updated_at` to the current time on every call that does not pass one: `tokens.cancel` reads `updated_at` to decide when a row left `cancelling` may be cancelled again, and treats a missing value as old enough.

## Upgrading the schema

Knex migration `0006` adds `sisp_payment_intents.request_hash` and `0007` adds `sisp_transactions.pos_id`, and the Prisma schema gains the unique constraints and indexes listed above. The adapters write every new column on insert, so run the migrations before deploying a new package version. [Upgrading](14-upgrading.md) lists the migrations each release adds, in order:

- knex: `npx @akira-io/sisp migrate` (or `autoMigrate: true`).
- Prisma: `npx @akira-io/sisp prisma --force`, `prisma migrate dev`, `prisma generate`. The unique constraints fail the migration if existing rows duplicate a `merchant_ref` or `merchant_session`; resolve those first.

A later migration adds a `created_at` index to `sisp_request_metadata`, the table the retention purge scans. On PostgreSQL with the `pg` client the knex migration runner wraps the whole run in one transaction, so that `CREATE INDEX` takes a SHARE lock and blocks every insert into that table until the run commits. `CREATE INDEX CONCURRENTLY` cannot run inside a transaction, so the migration cannot do this itself. On an installation where `sisp_request_metadata` is already large, and especially with `autoMigrate: true` where the run happens on application start, create the index by hand first:

```sql
CREATE INDEX CONCURRENTLY sisp_request_metadata_created_at_index ON sisp_request_metadata (created_at);
```

On PostgreSQL the migration looks for a plain index on `created_at` alone of that table, under any name: a valid, non-unique, non-partial B-tree index. When it finds one it records itself without touching the table, so a database prepared this way upgrades without taking the lock. An index on `created_at` that is not valid yet, because a `CREATE INDEX CONCURRENTLY` is still running or failed, stops the migration and is named in the error: wait for a running build, or drop a failed one with `DROP INDEX CONCURRENTLY` and build it again. The migration also stops when its own index name, `sisp_request_metadata_created_at_index`, is already taken by an index with another definition. MySQL 8 adds the index in place and sqlite databases are small, so neither needs this step.

The service-payment reference columns are added by knex migration `0009_add_transaction_service_payment_reference`. Run it before upgrading the application, even if you do not use service payments. The adapter writes the new columns on transaction creation. Both columns are nullable, so existing rows do not need a backfill. On PostgreSQL the migration sets a 5 second `lock_timeout` for its `ALTER TABLE` and restores the previous value afterwards. If another session holds the transactions table for longer, the migration fails with `55P03` (`lock_not_available`) and rolls back instead of queueing every later query on that table behind it; run it again once the table is quiet. With the `pg` client, `runMigrations` applies every pending migration in one transaction, so that rollback also undoes the migrations before 0009 in the same run, including the 0008 index. Under the `postgres` and `postgresql` aliases each migration commits on its own and only 0009 rolls back. Either way, with `autoMigrate` the application fails to start. Create the 0008 index concurrently first, as described above, so a retry does not rebuild it.

If you manage the schema with Prisma, copy these fields from the shipped `prisma/sisp.prisma` into your `SispTransaction` model rather than overwriting any local changes:

```prisma
entityCode      String? @map("entity_code") @db.VarChar(5)
referenceNumber String? @map("reference_number") @db.VarChar(9)
```

Create and review the migration, apply it before deploying the new package, and regenerate the Prisma Client. For SQLite, omit the `@db.VarChar` annotations; Prisma's SQLite connector does not support them.

Knex migration `0010_add_transaction_tokenized` adds `tokenized`, a non-null boolean that defaults to `false`. It records whether the original request carried a payment token, so token and card payments that share a `transactionCode` can be told apart. The token itself is not copied into the column; it stays in the encrypted `payload`. Rows written before the migration keep `false`; `transactionPaymentOperation` still recognises their token from the stored payload. Run the migration before deploying the new package: every adapter writes `tokenized` on transaction creation, and Drizzle refuses to start against a transactions table that lacks the column. Prisma users add this field to `SispTransaction`, create and apply the migration, then regenerate the Prisma Client:

```prisma
tokenized Boolean @default(false)
```

Knex migration `0011_create_tokens_table` and the `SispToken` Prisma model add `sisp_tokens`. Key rotation does not need them: on knex with `autoMigrate: false` before 0011 has run, on Drizzle with `autoMigrate: false` and a schema migrated by Drizzle Kit before the table existed, or on a Prisma Client generated from a schema without `SispToken`, `sisp rotate-key` skips `sisp_tokens` and rotates the other tables. On PostgreSQL, knex and Drizzle both resolve the configured name through the `search_path`, the way an unqualified query does, keep its capitals, and accept only a table: a view or an index of that name does not count. On the other dialects Drizzle asks the catalog for a table of that exact name (`sqlite_master` on SQLite, `information_schema.tables` in the current database on MySQL) and knex uses its own `schema.hasTable`.

Knex migration `0012_add_transaction_token_id` adds `token_id` to `sisp_transactions`: a nullable `bigint` holding the id of the `sisp_tokens` row a payment was made with, indexed as `sisp_transactions_token_id_index` (on MySQL the name is shortened to fit 64 characters when a custom table name makes it longer). There is no foreign key, so deleting a token row never fails because a payment still points at it, and the three adapters keep the same schema. Rows written before the migration, and every payment made without a stored token, keep `null`. Run the migration before deploying the new package: every adapter writes `token_id` on transaction creation, and Drizzle refuses to start against a transactions table that lacks the column. On PostgreSQL the migration adds the column and builds the index inside one transaction: `ADD COLUMN` takes an `ACCESS EXCLUSIVE` lock that it holds until the migration commits, so while the index is built over every existing row, reads and writes of `sisp_transactions` both wait, and so do payments and callbacks. On a large table, add the column and its index by hand before deploying, building the index with `CREATE INDEX CONCURRENTLY`, which does not block reads or writes; the migration then sees the column and moves on. Because the migration then skips the whole step, it does not create the index either, so create it with the name the migration uses:

```sql
ALTER TABLE sisp_transactions ADD COLUMN token_id BIGINT NULL;
CREATE INDEX CONCURRENTLY sisp_transactions_token_id_index ON sisp_transactions (token_id);
```

The same applies on any database where the column is added by hand: the column alone leaves payments by token unindexed. Prisma users add this field and index to `SispTransaction`, create and apply the migration, then regenerate the Prisma Client:

```prisma
tokenId BigInt? @map("token_id")

@@index([tokenId])
```

Knex migration `0013_create_token_request_pairs_table` creates `sisp_token_request_pairs` and fills it from `sisp_tokens` in the same run: the enrollment pair of every row, and the cancellation pair of every row that has one. Without that backfill an enrollment or cancellation still waiting for its SISP response when the package is upgraded would leave its pair unclaimed, a new request could sign the same pair, and the pending response would then be resolved against the wrong request. A pair that already appears twice in `sisp_tokens`, as the enrollment of one row and the cancellation of another, is claimed once, for the lower `token_id`. Pairs already in the table are skipped, so the backfill can run again safely. The pairs of cancellations before a token's latest one were never stored and cannot be recovered. Run the migration before deploying the new package: every adapter claims pairs on `tokens.enroll` and `tokens.cancel`, and both fail until the table exists. Drizzle with `autoMigrate: true` creates the table and runs the same backfill on every `migrate()`, so a run that failed halfway catches up on the next one, and on MySQL every `migrate()` takes the shared locks on `sisp_tokens` described below while it reads the table; as with the rest of its DDL, run it from one process at a time, since two concurrent backfills claiming the same missing pair fail one of them with a unique violation. With Drizzle Kit, create the table from `createSispTablesSql` or `sispDrizzleSchema` and run the backfill below yourself.

The backfill reads `sisp_tokens` as it stands when it runs. During a rolling deploy, instances still on the previous release keep writing enrollment and cancellation pairs without claiming them; the new release still refuses those pairs by reading `sisp_tokens`, including the current cancellation pair of the token being cancelled, except a cancellation pair that a later cancellation of the same token has replaced. Run the backfill below once more after the last instance of the previous release has stopped; it skips the pairs already claimed. On MySQL the `INSERT ... SELECT` takes shared locks on the `sisp_tokens` rows it reads, so token callbacks and enrollments wait for it to finish; on a large table, run it at a quiet moment.

Prisma users copy the `SispTokenRequestPair` model from the shipped `prisma/sisp.prisma`, create and apply the migration, run the backfill, then regenerate the Prisma Client:

```prisma
model SispTokenRequestPair {
  id              BigInt    @id @default(autoincrement())
  merchantRef     String    @map("merchant_ref") @db.VarChar(15)
  merchantSession String    @map("merchant_session") @db.VarChar(15)
  tokenId         BigInt    @map("token_id")
  createdAt       DateTime? @map("created_at")

  @@unique([merchantRef, merchantSession])
  @@map("sisp_token_request_pairs")
}
```

The backfill, for the default table names (quote the identifiers with backticks on MySQL):

```sql
INSERT INTO "sisp_token_request_pairs" ("merchant_ref", "merchant_session", "token_id", "created_at")
SELECT "claimed"."merchant_ref", "claimed"."merchant_session", MIN("claimed"."token_id"), MIN("claimed"."created_at")
FROM (
SELECT "enrollment_merchant_ref" AS "merchant_ref", "enrollment_merchant_session" AS "merchant_session", "id" AS "token_id", "created_at" AS "created_at" FROM "sisp_tokens"
UNION ALL
SELECT "cancellation_merchant_ref", "cancellation_merchant_session", "id", "updated_at" FROM "sisp_tokens"
WHERE "cancellation_merchant_ref" IS NOT NULL AND "cancellation_merchant_session" IS NOT NULL
) "claimed"
WHERE NOT EXISTS (SELECT 1 FROM "sisp_token_request_pairs" "existing" WHERE "existing"."merchant_ref" = "claimed"."merchant_ref" AND "existing"."merchant_session" = "claimed"."merchant_session")
GROUP BY "claimed"."merchant_ref", "claimed"."merchant_session"
```

`appKey` can be rotated without losing rows. It takes two deploys before `sisp rotate-key`: the first ships the new key only in `previousAppKeys`, the second promotes it to `appKey`. See [Security](07-security.md#rotating-appkey) for the procedure, the order the steps have to run in, and why the deploy cannot be rolled back afterwards. A key shorter than 32 characters is refused outside sandbox mode, so an installation still holding a short key needs `allowWeakAppKey: true` until the rotation onto a full-length key has finished.

## Request metadata retention

`RequestMetadataRepository.purgeOlderThan(cutoffIso, limit)` deletes one batch of `sisp_request_metadata` rows whose `created_at` is strictly before `cutoffIso`, ordered by `id`, and returns how many it deleted. A row whose `created_at` equals the cutoff is kept. All three adapters (knex, Prisma, Drizzle) implement it the same way: select up to `limit` stale ids ordered by `id` ascending, then delete that batch. Nothing calls it on its own; see [Security](07-security.md#request-metadata-retention) for the `security.metadataRetentionDays` setting, the `sisp prune-metadata` command, and why the deletion runs outside the payment and callback transactions. `countOlderThan(cutoffIso)` returns how many rows the same cutoff would select, with the same strict comparison, and deletes nothing; `sisp.countPrunableRequestMetadata()` uses it to report what a purge would remove.

## Maintenance and key rotation

`MaintenanceRepository.reencryptBatch(spec)` walks one page of a table in id order, decrypting each encrypted column under whatever key wrote it and re-encrypting it under the current key, one row at a time inside a row lock. All three adapters (knex, Prisma, Drizzle) implement it against the same tables and columns: `sisp_transactions.payload`, `sisp_transaction_attempts.payload` and `callback_payload`, `sisp_request_metadata.custom_metadata`, `sisp_tokens.token` together with `sisp_tokens.token_hash`, and the `payload` property nested inside `sisp_transaction_logs.old_values`/`new_values`. An `EncryptedColumn` with a `lookupHashColumn` (`token` names `token_hash`) has that column rewritten in the same update whenever the value is re-sealed: the new value is the HMAC-SHA256 of the token under the first key of `tokenCrypto().lookupKeys()`. A lookup column that is empty stays empty.

`sisp_transaction_logs` is the one table where the encrypted value is not a column on its own: `old_values` and `new_values` are JSON documents, and the payload is a property inside that document. `reencryptBatch` parses the document, rekeys the nested `payload` property, and writes the document back, leaving the rest of it untouched.

Each row visited lands in exactly one of five counters, and `processed` is their sum. A row is counted in `rewritten` when at least one of its values was rewritten. When nothing was rewritten, the row is counted in `unreadable` if at least one value failed to decrypt, otherwise in `plaintext` if at least one value carried no ciphertext at all, otherwise in `current`. A row that disappeared between the id scan and the row lock is counted in `vanished`.

`current` therefore means one thing only: every encrypted value of that row already carries the current key id. A row that produced no rewrite because it could not be read, or because it was never encrypted, is not counted there. A value that was never encrypted, written before the installation had an `appKey`, is left as it is: re-encrypting it is not the rotation's business, and it is not a failure.

The `unreadableValues` list of one `reencryptBatch` call holds every value that batch could not rewrite: ciphertext that no configured key decrypts, a JSON container that does not parse, and anything else that threw while the value was being rekeyed. Each entry carries the id, the column and the reason. The `unreadableValues` of `rotateEncryptionKey` is not that list: it is a sample of at most the first 50 values across every batch and every table, and `unreadableValueCount` carries the true total. `unreadable` counts rows and `unreadableValues` counts values, so its length can exceed `unreadable`: a row whose other column was rewritten is counted in `rewritten` while its failed value still appears in the list. The batch keeps going rather than raising. This is what lets `sisp rotate-key` walk past a bad row instead of stopping the whole rotation on it; see [Security](07-security.md#rotating-appkey) for the operator-facing command and its exit codes.

## Contract suite

The shared suite `tests/storage/contract.ts` checks adapter behavior on SQLite and PostgreSQL. MySQL coverage is limited to the targeted cases above. Passing the contract does not validate each production database configuration.

The rekey pass takes a real row lock only on a server that has one. `tests/storage/postgres/reencrypt-lock.test.ts` holds `SELECT ... FOR UPDATE` on a row from another connection and asserts that the knex and Drizzle rotations wait for it. The Prisma adapter has no equivalent run against a real server: its suite is generated against a sqlite datasource, where `FOR UPDATE` is a no-op.

## Custom adapters

Any ORM or persistence library can satisfy the `SispStorage` port. Implement the repository interfaces, including `tokens`, and the `tokenCrypto()`, `transaction()`, `destroy()`, and optional `migrate?()` methods, then inject the result.

`tokenCrypto()` returns the `TokenCrypto` port the vinti4 token vault works through: `hasCurrentKey()`, `seal(token)` (an envelope written with the adapter's cipher), `open(envelope)` and `lookupKeys()` (HMAC keys already derived for the token lookup, the current one first). It never returns a master key. An adapter that encrypts nothing answers `hasCurrentKey()` with `false` and `lookupKeys()` with an empty list, and token enrollment then refuses to start.

Every interface a custom adapter has to satisfy is exported from the package entry, along with the argument and return types its methods take: `TokenCrypto`, `MaintenanceRepository` with `ReencryptSpec`, `ReencryptResult` and `EncryptedColumn`, `TokenRepository` with `TokenRecord`, `NewTokenRecord`, `TokenChanges` and `ListTokensOptions`, `TokenRequestPairRepository` with `NewTokenRequestPair`, and `NewTransaction`, `TokenUsage`, `TransactionChanges`, `TransactionAttemptChanges`, `NewRequestMetadata`, `RateLimitHit`, `BlacklistEntry`, `TransactionItemData`, `ListTransactionsOptions` and `ListByTransactionOptions`. `tests/storage/custom-adapter.test-d.ts` implements the whole port from those exports alone, so the claim is checked rather than asserted:

```ts
import type { MaintenanceRepository, SispStorage } from '@akira-io/sisp';

class SequelizeStorage implements SispStorage {
  // ...implement all twelve repositories
}

const sisp = await createSisp({
  posId: '...',
  posAutCode: '...',
  storage: new SequelizeStorage(db),
});
```

Sequelize, TypeORM, and any other ORM follow the same pattern.

**Previous:** [Idempotency and Attempts](11-idempotency.md) | **Next:** [Stateless Mode](13-stateless-mode.md)
