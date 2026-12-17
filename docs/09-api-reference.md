# API Reference

## `@akira-io/sisp`

### Entry point

- `createSisp(config: SispConfig): Promise<Sisp>` boots knex, runs migrations when `autoMigrate` is on, and wires every service.
- `createStatelessSisp(config: StatelessSispConfig): StatelessSisp` wires the same gateway protocol with no database. See [Stateless Mode](13-stateless-mode.md).

### `StatelessSisp`

`Sisp extends StatelessSisp`, so every member below is also available on `Sisp`.

| Member | Description |
|--------|-------------|
| `payment()` | `PaymentBuilder` with fluent setters and `build()` |
| `buildRequestPayload(data)` | Signed `PaymentRequest` from raw data |
| `validateCallback(payload)` | Constant-time fingerprint check |
| `handleCallback(payload, expected?)` | Runs the callback pipeline, returns `{ verified, status, reason, payload }`. `verified` means the callback is authentic (fingerprint and amount/currency/code, plus `entityCode`/`referenceNumber` when given, matched against `correlation`, the `expected` argument, or the `expectedPayment` lookup); it is not a payment verdict. A `completed` callback with nothing to match against is rejected with `expected_payment_missing`. Check `status` for that - see [Stateless Mode](13-stateless-mode.md#verified-is-authenticity-not-a-payment-verdict). `status` is `null` on a rejected outcome, because it is derived from a `messageType` nobody authenticated |
| `generateSandboxPayload(data, status?, errorOverrides?)` | Signed fake callback for `success` (default), `failed`, or `service-payment`. Unknown statuses throw. `errorOverrides` replaces any of `errorCode`, `errorDescription`, `errorDetail` and `additionalErrorMessage` on a `failed` payload |
| `queryTransactionStatus(merchantRef)` | POS transaction-status API call |
| `driver(name?)` | Resolves the active or a named `SispDriver` |
| `on(event, listener)` / `off(...)` | Typed event subscription |
| `handlers` | `StatelessHttpHandlers` - framework-agnostic HTTP handlers used by the stateless adapters |
| `destroy()` | No-op on the base; overridden by `Sisp` |

### `Sisp`

| Member | Description |
|--------|-------------|
| `refund(transaction)` | `RefundBuilder` with `amount()`, `full()`, `reason()`, `process()` |
| `cancel(transaction, reason?)` | Cancels and emits `transaction:cancelled` |
| `manager` | `SispManager` with `extend(name, factory)` |
| `models` | `transactions`, `transactionItems`, `transactionAttempts`, `paymentIntents`, `invoices`, `transactionLogs`, `blacklist` |
| `storage` | The `SispStorage` the instance was built with. For a raw knex handle pass `sisp` to `knexOf(sisp)` from `@akira-io/sisp/knex` |
| `handlers` | `SispHttpHandlers` - framework-agnostic HTTP handlers used by the adapters. Key methods: `handlePayment`, `handlePaymentIntent`, `handleCallback`, `handleRetryPayment`, `handleCancel`, `handleRefund(request, transactionId, authorize?)` (denies by default), `handleTransactionStatus(request, ref, authorize?)`, `handleSandbox`, `handleCountries` |
| `handleCallback(payload)` | Runs the callback pipeline, returns `{ verified, status, reason, payload, transaction }`. Same caveat as the stateless entry: `verified` is authenticity, not a payment verdict |
| `queryTransactionStatus(transactionOrRef)` | POS transaction-status API call |
| `reconcileTransactionStatus(transaction)` | Applies the gateway verdict to one pending transaction |
| `reconcilePending(options?)` | Batch reconciliation, `{ skipped, checked, reconciled }` |
| `pruneRequestMetadata(options?)` | Deletes `sisp_request_metadata` rows older than `options.olderThanDays` (falls back to `security.metadataRetentionDays`) and returns `{ deleted }` for the whole run, not for the first batch. The window is required and must be a non-negative integer; `RetentionWindowRequiredError` and `RetentionWindowInvalidError` say which rule was broken. `options.batch` (default 500) must be an integer between 1 and 999 |
| `countPrunableRequestMetadata(options?)` | Counts what `pruneRequestMetadata` would delete for the same window, without deleting it. Backs `prune-metadata --dry-run` |
| `rotateEncryptionKey(options?)` | Re-encrypts every stored payload onto the current `appKey`, recomputing `sisp_tokens.token_hash` for every token it re-seals, in pages of `options.batch` (default 200, must be an integer between 1 and 999), returns `{ processed, rewritten, current, plaintext, unreadable, vanished, unreadableValues, unreadableValueCount, stoppedEarly, stoppedAtTable }`. `processed` counts rows and equals the sum of the five row counters; `unreadableValues` lists at most the first 50 failed values, each `{ table, id, column, reason }`, while `unreadableValueCount` counts them all. `stoppedEarly` is true when the rotation gave up because nothing in one table was readable, and `stoppedAtTable` names that table, or is `null` when `stoppedEarly` is false. See [Security](07-security.md#rotating-appkey) |
| `tokens` | `SispTokens`, see below |
| `forCredentials(credentials)` | `ScopedSisp` for multi-merchant setups. Its `tokens.enroll`, `tokens.cancel` and `tokens.pay` throw `TokenCredentialsError` only when its `posId` or `posAutCode` differs from the default credentials |
| `signedRetryUrl(id)` / `signedCancelUrl(ref)` | HMAC-signed lifecycle URLs. The retry of a stored token payment reads the token from `sisp_tokens` and checks it again; an unusable token answers `409`. See [Retry](05-transaction-management.md#retry) |
| `destroy()` | Closes the database pool |

### `sisp.tokens`

The full cycle is `enroll`, then `pay` as many times as the token allows, then `cancel`. See [Stored token lifecycle](05-transaction-management.md#stored-token-lifecycle).

| Method | Description |
|--------|-------------|
| `enroll({ ownerReference, minimumAmount })` | `Promise<PaymentRequest>`. Writes a `pending` row and returns the signed enrollment request. `ownerReference` is trimmed and has 1 to 255 characters; `minimumAmount` is between 0.01 and the configured maximum payment amount |
| `cancel(id, ownerReference)` | `Promise<PaymentRequest>`. Moves an `active` token of that owner, or one left `cancelling` for longer than `tokens.staleCancellationMinutes`, to `cancelling` with a new cancellation pair and returns the signed cancellation request (transaction code `7`, amount `0`). The request carries the token in clear text for the auto-submitting form only; never log or persist it. Throws `StoredTokenUnavailableError` for an unknown id, another point of sale, another owner, a token that is neither `active` nor stale `cancelling`, or a `cancelling` token younger than the limit |
| `pay(input)` | `Promise<{ transaction, paymentRequest }>`. Signs a payment `6`, `2` or `3` with an `active` token of `input.ownerReference` and persists it as a `pending` transaction with `token_id` and `tokenized: true`. `input` is `StoredTokenPaymentInput`: `tokenId`, `ownerReference`, the payment form fields (`amount`, `items`, `currency`, `locale`, `customer_*`, `entityCode`, `referenceNumber`), an optional `transactionCode` (`StoredTokenTransactionCode`, `'6'` by default) and an optional `request` (`HttpRequestInfo`) that turns on the blacklist, the rate limits and the request metadata. The returned request carries the token in clear text for the auto-submitting form only; never log or persist it. Throws, among others, `TokenEncryptionKeyMissingError`, `TokenCredentialsError`, `InvalidStoredTokenPaymentError`, `StoredTokenUnavailableError` or `StoredTokenLimitExceededError` before writing anything; with `request`, `BlacklistedIdentifierError` or `RateLimitExceededError` before the transaction is written; and, while persisting it, `DuplicatePaymentIdentifierError` or `UnableToGenerateUniquePaymentIdentifiersError`, or `SispError` when a custom storage adapter does not store `token_id`. See [Paying with a stored token](05-transaction-management.md#paying-with-a-stored-token) |
| `find(id)` | `Promise<TokenSummary \| null>`, `null` for an unknown id or another point of sale |
| `listByOwner(ownerReference, options?)` | `Promise<TokenSummary[]>` for the current point of sale, in id order. `options` is `ListTokensOptions` (`{ limit?, afterId? }`): `limit` defaults to 100 and cannot exceed 500, and `afterId` is the id of the last token of the previous page. Out-of-range values throw `SispError` |

`TokenSummary` is `{ id, ownerReference, status, description, panLast4, minimumAmount, maxTransactions, maxAmount, limitDate }`. `TokenStatus` is `pending`, `active`, `failed`, `cancelling` or `cancelled`. The token itself is never part of a summary. See [Token enrollment](05-transaction-management.md#token-enrollment), [Token cancellation](05-transaction-management.md#token-cancellation) and [Paying with a stored token](05-transaction-management.md#paying-with-a-stored-token).

### Events

| Event | Mode | Payload |
|-------|------|---------|
| `payment:completed` / `payment:failed` / `payment:pending` | stateful only | `{ transaction, payload }` |
| `callback:verified` / `callback:rejected` | both | `{ payload, status, reason }`, emitted in both stateless and stateful mode. `status` is `null` on `callback:rejected`, except on a `UserCancelled` request, where `cancelled` comes from the package rather than the payload. `callback:verified` fires for every authentic, matching callback, including declines - check `status`, not the event name, before fulfilling anything. For a `UserCancelled` request, `callback:rejected` fires only when the reference matches a payment the consumer recorded (see [Stateless mode](13-stateless-mode.md) for exact conditions in each mode). Both routes also reject with `callback_replayed` for a duplicate delivery and `unknown_transaction` for a reference nobody created |
| `transaction:cancelled` | stateful only | `{ transaction, reason }` |
| `transaction:refund-prepared` | stateful only (local preparation, not submitted) | `{ transaction, amount, reason }` |
| `transaction:refunded` | stateful only (a verified total reversal callback settled a prepared total refund) | `{ transaction, amount, reason }` |
| `transaction:reconciled` | stateful only | `{ transaction }` after a confirmed status is saved |
| `token:enrolled` / `token:enrollment-failed` | stateful only | `{ token: TokenSummary, reason }` |
| `token:cancelled` / `token:cancellation-failed` | stateful only | `{ token: TokenSummary, reason }`; `reason` is `null` on `token:cancelled` |
| `token:callback-rejected` | stateful only | `{ reason, merchantRef, merchantSession }`, never the token or the payload |

### Utilities

`fromCents`, `toCents`, `toThousandths`, `computeToken`, `generatePaymentFingerprint`, `generateCallbackFingerprint`, `generateRefundFingerprint`, `validateCallbackFingerprint`, `verifiedCallbackPayload`, `callbackPayloadFrom`, `callbackPayloadToFormFields`, `paymentRequestToFormFields`, `paymentRequestOperation`, `paymentAttemptOperation`, `transactionPaymentOperation`, `resolvePaymentOperation`, `PaymentOperationKind`, `paymentRequestDataFrom`, `validatePaymentInput`, `allCountries`, `findCountryByNumeric`, `getCountryName`, `getCountryFlag`, `getCountryNumericCode`, `mapTransactionStatus`, `MessageType`, `MerchantResponse`, `SUCCESS_MESSAGE_TYPES`, `TOKEN_LIFECYCLE_MESSAGE_TYPES`, `isSuccessMessageType`, `isTokenLifecycleMessageType`, `isErrorMessageType`, `booleanSetting`, `structuredErrorFrom`, `callbackErrorFrom`, `resolveStatelessConfig`, `readStatelessResult`, `signStatelessResult`, `statelessResultData`, `isCallbackRejectionReason`.

`validateCallbackFingerprint(token, payload)` returns `true` for a token payment response `B` that only the formula of the SISP Java example verifies, without blanking the fields that formula does not sign (`merchantRespPan`, `merchantRespAdditionalErrorMessage` and the three error fields); only the callback pipelines blank them. Do not trust those fields from a direct call: use `verifiedCallbackPayload(token, payload)`, which returns the trusted payload, with those fields blanked in that case, or `null`. See [Security](07-security.md#fingerprints).

`readStatelessResult` returns `SignedStatelessResultData`, not `StatelessPaymentResponseData`: its `error` is a `CarriedPaymentError` with `code` and `customerMessage` only, because the signed URL does not carry the gateway diagnostics. See [Stateless mode](13-stateless-mode.md#what-survives-the-signed-result-url).

`runMigrations`, `createKnexInstance`, `PayloadCipher`, and `runWithLogSource` moved to `@akira-io/sisp/knex` (see below) so the main entry stays knex-free at the type level.

### Errors

`SispError` is the base class for `BlacklistedIdentifierError`, `RateLimitExceededError`, `TransactionNotFoundError`, `TransactionStateError`, `DuplicatePaymentIdentifierError`, `PaymentIntentAlreadyProcessingError`, `IdempotencyKeyReusedError`, `PaymentRetryLimitExceededError`, `UnableToGenerateUniquePaymentIdentifiersError`, `MissingThreeDSecureDataError`, `TransactionStatusTransportError`, `CorrelationRequiredError`, `RetentionWindowError`, `InvalidTokenEnrollmentError`, `TokenEncryptionKeyMissingError`, `TokenCredentialsError`, `StoredTokenUnavailableError`, `StoredTokenLimitExceededError`, `InvalidStoredTokenPaymentError` and `InvalidTokenCancellationError`.

`InvalidTokenEnrollmentError` carries `invalidFields` (`ownerReference`, `minimumAmount`, and `merchantRef` or `merchantSession` when a generator returns an identifier that is not exactly 15 characters). `TokenEncryptionKeyMissingError` means the storage has no current encryption key. `TokenCredentialsError` means enrollment, cancellation or a stored token payment was attempted on a scoped instance whose `posId` or `posAutCode` differs from the default credentials. `StoredTokenUnavailableError` ("The token is not available for this operation.") carries `tokenId` and means `tokens.cancel` found no token with that id, of the current point of sale and of that owner, that it may cancel: one that is `active`, or `cancelling` for longer than `tokens.staleCancellationMinutes`. From `tokens.pay` it means no `active` token with that id, of the current point of sale and of that owner. The retry route of a stored token payment answers `409` with the message of `StoredTokenUnavailableError` or `StoredTokenLimitExceededError` when the token is no longer usable. `StoredTokenLimitExceededError` carries `tokenId` and `limit`, a `StoredTokenLimit` value (`limit-date`, `max-transactions`, `max-amount` or `minimum-amount`) naming the local limit the payment would break. `InvalidStoredTokenPaymentError` carries `errors`, the field errors of the payment with the keys of the HTTP 422 response of `POST /payment`. `InvalidTokenCancellationError` carries `invalidFields`: `amount` when a request with transaction code `7` was signed with an amount other than exactly `0`, and `merchantRef` or `merchantSession` when `tokens.cancel` got an identifier that is not exactly 15 characters from a generator. The rejection reasons for the token callback are listed in [Token enrollment](05-transaction-management.md#token-enrollment).

`RetentionWindowError` is itself the base for `RetentionWindowRequiredError`, thrown when neither `olderThanDays` nor `security.metadataRetentionDays` is set, and `RetentionWindowInvalidError`, thrown when the window is negative, fractional or `NaN`. The `prune-metadata` command catches the base class and reports either as a usage error.

`PaymentIntentAlreadyProcessingError` maps to HTTP 409 in the payment handler when an idempotency key is currently reserved but not yet linked to a transaction. `IdempotencyKeyReusedError` maps to HTTP 409 when a key is replayed with a different request body.

`CorrelationRequiredError` is thrown by `StatelessSispHttpHandlers.handlePayment` / `handlePaymentIntent` when no `correlation` store is configured. The stateless router only mounts those routes when `correlation` is present, so this only fires if you mount the handler by hand. See [Stateless Mode](13-stateless-mode.md).

## `@akira-io/sisp/express`

- `sispRoutes(sisp, options?)` returns an Express `Router`. Options: `authorizeRefund(req)` (denies by default), `authorizeTransactionStatus(req)` (allows by default).
- `statelessSispRoutes(statelessSisp)` returns an Express `Router` for a `StatelessSisp`.

## `@akira-io/sisp/fastify`

- `sispFastifyPlugin` to register with `{ sisp, prefix, authorizeRefund?, authorizeTransactionStatus? }`.
- `statelessSispFastifyPlugin` to register with `{ sisp: statelessSisp, prefix }`.

## `@akira-io/sisp/nest`

- `SispModule.forRoot({ sisp, authorizeRefund?, authorizeTransactionStatus?, globalPrefix? })` dynamic module, `createSispController(path)`, and the `SISP` injection token. The controller path comes from the `basePath` of the instance.
- `StatelessSispModule.forRoot({ sisp: statelessSisp, globalPrefix? })` dynamic module, `createStatelessSispController(path)`, and the `STATELESS_SISP` injection token.

## `@akira-io/sisp/knex`

Knex-typed surfaces kept off the main entry so a stateless consumer never needs `knex` installed to typecheck. See [Storage Adapters](12-storage-adapters.md).

- `knexOf(sisp)` returns the typed `Knex` instance backing a `Sisp`, or `undefined` at runtime when a non-knex storage is injected - the return type is `Knex | undefined`, matching that.
- `SispKnexDatabaseConfig` - `SispDatabaseConfig` with `connection` typed as knex's own `Knex.Config['connection']`, including the connection-provider function form. Assignable to `createSisp`'s `database` option.
- `createKnexInstance(config)`, `runMigrations(db, tables)`, `MIGRATIONS_TABLE`, `PayloadCipher`, `runWithLogSource(source, callback)`.

## CLI

```bash
npx sisp migrate
npx sisp reconcile-pending [--older-than <minutes>] [--limit <n>] [--force]
npx sisp prisma [--out <path>] [--print] [--models-only] [--force]
npx sisp prune-metadata [--older-than-days <n>] [--batch <n>] [--dry-run]
npx sisp rotate-key [--batch <n>]
```

`sisp help`, `sisp --help` and `sisp` with no command print the usage above and exit `0`.

Exit codes:

| Code | Meaning |
|---|---|
| `0` | The command completed. Every command except `rotate-key` returns `0` on completion |
| `1` | Usage or configuration error: an unknown command, an invalid flag value, a missing config file, or an existing Prisma schema without `--force` |
| `2` | `rotate-key` only: the rotation finished but left at least one value it could not read, so the old key must stay in `previousAppKeys` |

**Next:** [Architecture](10-architecture.md)
