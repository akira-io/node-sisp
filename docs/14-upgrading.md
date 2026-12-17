# Upgrading

## From 1.0.0-beta.6 to 1.0.0-beta.7

This release changes the database schema, removes a few exports, and turns on behaviour that 1.0.0-beta.6 documented but did not enforce. Work through it in this order:

1. Read [There is no way back to 1.0.0-beta.6](#there-is-no-way-back-to-100-beta6) and take a backup.
2. Apply the [database migrations](#database-migrations-in-order) before deploying the new package. Every adapter writes the new columns on insert, and Drizzle refuses to start against tables that lack them.
3. Replace the [removed exports](#removed-exports).
4. If you wrote your own storage, add what [custom storage adapters](#custom-storage-adapters) now require.
5. Review the [behaviour changes](#behaviour-changes) that apply to your integration.

### There is no way back to 1.0.0-beta.6

From this release on, every encrypted value the package writes uses the `sisp.v2` envelope, which stamps the key id into the value. That covers transaction and attempt payloads, transaction log values and request metadata, on any write, not only during a `sisp rotate-key` run. 1.0.0-beta.6 only recognises `sisp.v1`: it returns a `sisp.v2` value as the raw envelope string instead of decrypting it, and encrypts that string again if it writes the row back. Rolling back after the first write therefore breaks every row written since. `sisp.v1` values written by 1.0.0-beta.6 stay readable here and need no migration.

Back up the database before deploying, and treat the deploy as one-way. The migrations have no `down` step either. See [Security](07-security.md#rotating-appkey) for the key rotation that the new envelope makes possible.

### Database migrations, in order

Six knex migrations are new since 1.0.0-beta.6. Run them with `npx @akira-io/sisp migrate` (or `autoMigrate: true`) before the new package serves traffic. Prisma users copy the matching fields from the shipped `prisma/sisp.prisma`, create and apply a migration, and regenerate the Prisma Client. Drizzle Kit users regenerate from `sispDrizzleSchema`.

| Migration | What it does | Details |
|-----------|--------------|---------|
| `0008_add_request_metadata_created_at_index` | Index on `sisp_request_metadata.created_at`, the column the retention purge scans | [Below](#0008-on-a-large-table-and-on-prisma) |
| `0009_add_transaction_service_payment_reference` | Nullable `entity_code` (`varchar(5)`) and `reference_number` (`varchar(9)`) on `sisp_transactions` | [Storage Adapters](12-storage-adapters.md#upgrading-the-schema) |
| `0010_add_transaction_tokenized` | Non-null `tokenized` boolean on `sisp_transactions`, default `false` | [Storage Adapters](12-storage-adapters.md#upgrading-the-schema) |
| `0011_create_tokens_table` | The `sisp_tokens` table for stored vinti4 tokens | [Token storage](12-storage-adapters.md#token-storage) |
| `0012_add_transaction_token_id` | Nullable `token_id` on `sisp_transactions`, indexed, no foreign key | [Storage Adapters](12-storage-adapters.md#upgrading-the-schema) |
| `0013_create_token_request_pairs_table` | The `sisp_token_request_pairs` table, backfilled from `sisp_tokens` in the same run | [Storage Adapters](12-storage-adapters.md#upgrading-the-schema) |

With the `pg` client, the runner applies every pending migration in one transaction. `0009`, `0010` and `0012` all alter `sisp_transactions`, so the `ACCESS EXCLUSIVE` lock the first of them takes lasts until the whole run commits, including the index `0012` builds and the `0013` backfill. `0009` waits at most 5 seconds for that lock; if another session holds the table longer, it fails with `55P03` and the whole run rolls back, so run it again once the table is quiet. On a large table, add the `0012` column and build its index by hand first, as [Storage Adapters](12-storage-adapters.md#upgrading-the-schema) shows.

#### 0008 on a large table and on Prisma

On PostgreSQL with the `pg` client, the knex migration runner wraps the run in one transaction, so `CREATE INDEX` blocks every insert into `sisp_request_metadata` until the run commits. When that table is already large, create the index by hand first, under the name knex uses, and the migration will skip it:

```sql
CREATE INDEX CONCURRENTLY sisp_request_metadata_created_at_index ON sisp_request_metadata (created_at);
```

Prisma users add the index to the `SispRequestMetadata` model, create and apply the migration before deploying, then regenerate the Prisma Client:

```prisma
@@index([createdAt])
```

MySQL 8 adds the index in place, and SQLite databases are small, so neither needs the manual step.

### Removed exports

| Removed | Use instead |
|---------|-------------|
| `ErrorMessageType`, `SuccessMessageType`, `errorMessageTypeFromValue`, `successMessageTypeFromValue` | `MessageType`, `SUCCESS_MESSAGE_TYPES`, `isSuccessMessageType`, `isErrorMessageType` |
| `errorMessageTypeLabel`, `successMessageTypeLabel`, `errorCategoryLabel`, `errorActionLabel` | No replacement: the package no longer ships translated labels. Show `PaymentErrorData.customerMessage` to the customer |
| `PaymentErrorData.label`, `category`, `categoryLabel`, `action`, `actionLabel` | `PaymentErrorData` now carries `code`, `description`, `detail` and `customerMessage`. `structuredErrorFrom` takes a `CallbackPayload` |
| `SispController`, `StatelessSispController` (`@akira-io/sisp/nest`) | `createSispController(path)` and `createStatelessSispController(path)`, which `SispModule.forRoot` and `StatelessSispModule.forRoot` call for you |
| `Sisp.db` | `knexOf(sisp)` from `@akira-io/sisp/knex`. It reads the handle from `sisp.storage` and returns `undefined` when the storage is not knex-backed |

The Nest controllers used to be mounted at a fixed `sisp` path. They now mount at the configured `basePath`, so an application with a non-default `basePath` sees its routes move to that path. With `app.setGlobalPrefix(...)`, repeat the prefix in the new `globalPrefix` option of `forRoot`; `forRoot` throws at startup when `basePath` does not start with it. See [NestJS](06-adapters.md#nestjs).

The `Sisp` constructor lost its second argument, `db`, and takes a new required `tokens` argument, a `SispTokens` instance, at the end. Every argument after `config` therefore moves one position. Code that builds the instance through `createSisp` is unaffected.

### Custom storage adapters

A `SispStorage` you wrote yourself has to implement the following before it compiles against this release:

- `requestMetadata.purgeOlderThan(cutoffIso, limit)` and `requestMetadata.countOlderThan(cutoffIso)`. See [Request metadata retention](12-storage-adapters.md#request-metadata-retention).
- `maintenance`, the repository `sisp rotate-key` uses to re-encrypt rows in batches. See [Maintenance and key rotation](12-storage-adapters.md#maintenance-and-key-rotation).
- `tokens`, `tokenRequestPairs`, `tokenCrypto()` and `transactions.tokenUsage(tokenId)`. See [Token storage](12-storage-adapters.md#token-storage). An adapter that encrypts nothing answers `tokenCrypto().hasCurrentKey()` with `false` and `lookupKeys()` with an empty list.
- The `entity_code`, `reference_number`, `tokenized` and `token_id` fields on `TransactionRecord`.

`transactionAttempts.createForPayment` no longer receives the request fingerprint of a payment that carries a token, nor the token of a stored token payment. An adapter that read either from that argument must stop relying on it.

### Behaviour changes

#### Refunds are prepared, not performed

`sisp.refund(...)` and `POST /refund/:transaction` prepare and record a reversal locally; they do not submit it to SISP or return funds. The transaction stays `completed`, its `refunded_at` does not change, and the package emits `transaction:refund-prepared` instead of `transaction:refunded`. The HTTP route answers `success: false` with `refundStatus: 'not_submitted'`. The transaction becomes `refunded`, and `transaction:refunded` is emitted, only when SISP confirms a total reversal through a verified `messageType` `10` callback. See [Refund](05-transaction-management.md#refund).

`sisp.cancel(transaction)` and the signed cancel route throw `TransactionStateError` (HTTP 400) for a refunded transaction instead of cancelling it. `sisp.handlers.handleRefund` denies the refund when called without an `authorize` argument.

#### Rate limiting and metadata settings now apply

`rateLimiting.perMerchant`, `rateLimiting.perUser` and `security.collectMetadata` were part of the configuration before but nothing read them. They now apply:

- `perUser` keeps its default of 50 payments per hour per customer, keyed on an HMAC of the customer email or, without one, the phone. Installations that never configured it start being limited on upgrade. Set `perUser: { enabled: false }`, or a higher `limit`, if that default does not fit.
- `perMerchant` now ships disabled, because exceeding it blocks every payment for the merchant until the window ends.
- `collectMetadata: false` now stops writing to `sisp_request_metadata`.

See [Configuration](02-configuration.md).

#### Transaction codes 5 and 7

Token enrollment (`5`) and token cancellation (`7`) are no longer accepted as payment transaction codes. The payment builder throws `UnsupportedTokenLifecyclePaymentError`, the HTTP payment forms and retries reject them, and a `transactionCode` of `'5'` or `'7'` in the configuration throws the same error at startup. Enroll and cancel tokens through `sisp.tokens` instead.

#### Callbacks

- Error responses (`messageType` `6`) are now verified with the error fingerprint. 1.0.0-beta.6 failed their fingerprint and reported them as tampered; they now arrive as `callback:verified` with status `failed`. A `callback:verified` listener that assumed success must check the status.
- In stateful mode, a verified total reversal (`messageType` `10`) that matches a prepared total refund now settles the transaction as `refunded`. One with no prepared request is rejected with `unmatched_reversal_callback`. Partial refund results (`?`) are rejected with `unsupported_reversal_callback`. Stateless mode keeps no prepared requests and rejects every reversal result with `unsupported_reversal_callback`.
- Token lifecycle messages (`A`, `C`) on the payment callback are rejected with `unsupported_token_lifecycle` and change no transaction.
- `CallbackRejectionReason` gains nine values, so an exhaustive `switch` over it stops compiling until it handles them: `unsupported_reversal_callback`, `unmatched_reversal_callback`, `unsupported_token_lifecycle`, `callback_reference_mismatch`, `unknown_token_request`, `token_already_enrolled`, `unsupported_token_callback`, `malformed_token_callback` and `unexpected_merchant_response`.
- `CallbackOutcome.status`, `CallbackEvent.status` and `StatelessPaymentResponseData.status` can be `null`: a rejected callback has no status. Only the `callback:rejected` event of a user cancellation still carries `cancelled`. Read `verified` first.
- The stateful callback route emits `callback:rejected` with `callback_replayed` and `unknown_transaction`, where it previously emitted nothing.

`mapTransactionStatus` changed for these message types:

| `messageType` | 1.0.0-beta.6 | 1.0.0-beta.7 |
|---------------|--------------|--------------|
| `10` | `completed` | `pending` |
| `?` | `pending` | `pending` |
| `A`, `C` | `completed` | `pending` |
| `6` | `failed` | `failed` |
| other values 1.0.0-beta.6 listed as error types, such as `1`, `3` or `51` | `failed` | `pending` |

#### Callback pipeline order

The default `pipelines.callback` array gains `SettleTotalReversal` right after `ValidateFingerprint`, which moves every later pipe one position down:

| Position | 1.0.0-beta.6 | 1.0.0-beta.7 |
|----------|--------------|--------------|
| 0 | `ResolveTransaction` | `ResolveTransaction` |
| 1 | `ValidateFingerprint` | `ValidateFingerprint` |
| 2 | `EnsureCallbackMatchesTransaction` | `SettleTotalReversal` |
| 3 | `ApplyTransactionStatus` | `EnsureCallbackMatchesTransaction` |
| 4 | `DispatchPaymentEvents` | `ApplyTransactionStatus` |
| 5 | | `DispatchPaymentEvents` |

A `pipelines.callback` function that picks or replaces pipes by index now touches the wrong pipe. Select them by `pipe.constructor.name` instead.

#### Everything else that can break an integration

- Fingerprints: payments with a vinti4 token now sign the token, and payment requests that carry `entityCode` or `referenceNumber` sign both. So does `generatePaymentFingerprint` for such input.
- Payment forms refuse a raw `token` or `tokenId` in the body; build token payments on the server. Replaying the payment intent of a raw token payment answers 409, and the request fingerprint of token payments no longer appears in storage, events or the refund response.
- Service payments (transaction code `2`) need an `entityCode` of exactly 5 digits and a `referenceNumber` of exactly 9. Recharges (`3`) accept at most 5 and 9 digits, and both fields stay optional there. Anything else, including non-digits, is refused: 422 on the routes, `InvalidServicePaymentReferenceError` in the builder. A retry or replay whose stored reference is invalid answers 422 with an `errors` object.
- Callbacks whose echoed service reference differs from the payment are rejected with `callback_reference_mismatch`.
- `onEventListenerError` no longer receives side-effect failures (invoice stub, metadata, invoice status, current-attempt lookup, user-cancelled cancellation). Configure `onSideEffectError` for those.
- Stateless mode: `readStatelessResult` returns `SignedStatelessResultData`, without `error.description` and `error.detail`; read them from the `callback:verified` event. The signed result URL carries `hasError`, `errorCode` and `errorMessage` instead of `messageType`. See [Stateless Mode](13-stateless-mode.md#what-survives-the-signed-result-url).
- Sandbox: `POST /sandbox` without a `status` renders a chooser instead of auto-submitting, so test suites send `status=success` explicitly. Unknown statuses fail. The default decline is now `F` / `FALHA NA AUTENTICACAO CLIENTE`. `generateSandboxPayload` throws for `cancelled` and `tampered`. See [Choosing an outcome](08-sandbox-testing.md#choosing-an-outcome).
- `callbackPayloadToFormFields` omits `merchantRespPurchaseAmount`, `currency`, `transactionCode` and `posID` when the payload does not carry them, and writes the reload code as `merchantRespReloadCode`, the field SISP sends, instead of `reloadCode`. Callback parsing reads it from `merchantRespReloadCode` too.
- Prisma: transaction item `metadata` is stored as a JSON document. Rows written before stay readable but opaque to JSON operators until rewritten.

**Previous:** [Stateless Mode](13-stateless-mode.md) | **Next:** [Index](00-index.md)
