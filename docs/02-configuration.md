# Configuration

`createSisp(config)` accepts a single object. Only `posId`, `posAutCode`, and `database` are required; every other key mirrors `config/sisp.php` from the Laravel package and keeps the same default.

## Credentials and gateway

| Key | Default | Description |
|-----|---------|-------------|
| `posId` | required | Virtual POS terminal id issued by SISP |
| `posAutCode` | required | Virtual POS terminal password, source of every fingerprint |
| `url` | `''` | Gateway payment URL used by the production driver |
| `currency` | `'132'` | ISO 4217 numeric code, Cabo Verde Escudo. Signed for a payment request whose currency is omitted or empty. `sisp.payment()` and the sandbox also sign it for a whitespace-only currency, which the HTTP routes and `sisp.tokens.pay` refuse |
| `languageMessages` | `'EN'` | Language for gateway response messages |
| `fingerprintVersion` | `'1'` | Payment request fingerprint version |
| `is3DSec` | `'0'` | Set `'1'` to require 3D Secure customer data |
| `transactionCode` | `'1'` | Default transaction type (purchase) |

SISP issues two different numbers, and this package wants only one of them. `posId` is the Virtual POS
terminal. The merchant id is a separate number that never leaves your records: it is not part of the
payment payload and not part of any fingerprint, so there is no config key for it.

Passing the merchant id as `posId` is the easiest mistake to make here, and the symptom does not point
at it. `posId` is hashed into every payment request fingerprint, so the gateway rejects each attempt
before it ever reaches the card form, answering with `messageType 6` and `Fingerprint Invalid`. The
error names the fingerprint, not the field, so it reads like a broken signature rather than a swapped
value.

## Application wiring

| Key | Default | Description |
|-----|---------|-------------|
| `database` | required | `{ client, connection, autoMigrate }` passed to knex. `connection` is typed loosely (`string \| object \| (() => object \| Promise<object>)`) on the main entry so consumers do not need `knex` installed to typecheck; import `SispKnexDatabaseConfig` from `@akira-io/sisp/knex` for the fully-typed knex connection shapes, including knex's connection-provider function form for rotating credentials |
| `database.autoMigrate` | same as `sandbox` | Bundled knex storage only. Run migrations before deploying if startup migrations are disabled. Injected storage manages its own schema. |
| `appKey` | `null` | Key for payload encryption (AES-256-GCM) and signed URLs. Required by `createSisp` to persist payloads; at least 32 characters outside sandbox mode |
| `previousAppKeys` | `[]` | Keys that used to be `appKey`, or the key about to become it, kept only so rows they encrypted stay readable and their tokens stay findable during a [rotation](07-security.md#rotating-appkey). Cannot be combined with a caller-provided `storage`; see below |
| `baseUrl` | `''` | Absolute origin used when building route URLs |
| `basePath` | `'/sisp'` | Mount path of the HTTP routes. Normalized to a leading slash and no trailing slash, so `pay`, `/pay` and `/pay/` all resolve to `/pay` |
| `urlMerchantResponse` | callback route | Where SISP posts the payment result |
| `redirectUrl` | `'/'` | Fallback redirect for cancelled or unknown callbacks |
| `frontendResultUrl` | `null` | When set, a processed callback redirects the browser to `${frontendResultUrl}?ref=…` instead of the JSON result page, handing control to a SPA |
| `driver` | derived | `'production'`, `'sandbox'`, or a custom driver name |
| `sandbox` | `false` | Selects the sandbox driver when no explicit `driver`. Refused when `NODE_ENV` is `production` unless `allowSandboxInProduction` is `true` |
| `allowSandboxInProduction` | `false` | Opt-in to keep the public `/sandbox` route with `NODE_ENV=production` |
| `allowWeakAppKey` | `false` | Accept an `appKey` shorter than 32 characters outside sandbox mode, for installations that still have to rotate |
| `idempotency.excludeFromHash` | `_token`, `_csrf`, `_method`, `csrf_token`, `authenticity_token` | Body fields left out of the idempotency request hash, on top of `idempotency.requestKeys` |
| `allowRetry` | `true` | Enables the retry flow for failed payments |
| `tables` | `sisp_*` | Override any of the package table names, including `tables.tokens` (default `sisp_tokens`) and `tables.tokenRequestPairs` (default `sisp_token_request_pairs`) |
| `tokens.staleCancellationMinutes` | `30` | Minutes after which `sisp.tokens.cancel` may sign a token cancellation again for a row still `cancelling`. A positive integer; anything else throws `SispError` when the instance is created |

### `previousAppKeys` with your own storage

`createSisp` throws when `previousAppKeys` is set together with a caller-provided `storage`, because the adapter you built already owns its cipher and the package cannot reach into it:

```
`previousAppKeys` cannot be honoured with a caller-provided `storage`: pass { current, previous } as the app key to createDrizzleStorage, createPrismaStorage or KnexStorage.create instead.
```

On Prisma, Drizzle or an injected knex storage, leave `previousAppKeys` out of the `createSisp` config and pass the keys to the adapter factory:

```ts
const storage = createPrismaStorage(
  prisma,
  DEFAULT_TABLES,
  { current: process.env.APP_KEY, previous: [process.env.APP_KEY_PREVIOUS] },
  { provider: 'postgresql' },
);
```

Vinti4 tokens are sealed and looked up through the port the adapter exposes as `storage.tokenCrypto()`, never with `appKey` from the `createSisp` config, so a token sealed under the previous key stays readable for as long as the adapter carries that key.

The rotation procedure in [Security](07-security.md#rotating-appkey) is otherwise the same.

## Guards

```ts
rateLimiting: {
  enabled: true,
  perIp: { enabled: true, limit: 100, windowSeconds: 3600 },
  perIpStatus: { enabled: true, limit: 3600, windowSeconds: 3600 },
  perMerchant: { enabled: false, limit: 500, windowSeconds: 3600 },
  perUser: { enabled: true, limit: 50, windowSeconds: 3600 },
},
security: {
  collectMetadata: true,
  clientIp: (request) => headerValue(request, 'x-real-ip'),
  metadataRetentionDays: null,
},
```

`rateLimiting` guards the payment pipeline with three fixed windows, checked in order: `perIp`, then `perMerchant`, then `perUser`. The first window that is exceeded raises HTTP 429 and the remaining windows record no hit for that request, so the scopes are ordered, not independent. A rule with `enabled: false` is skipped entirely, and `enabled: false` at the top level turns off all three. The refund route applies only `perIp`, and the transaction-status route only `perIpStatus`, each on its own bucket.

`perIp` keys on the resolved client IP. `perMerchant` keys on the `posId` of the `Sisp` instance handling the request, so it caps that merchant regardless of how many addresses the traffic arrives from; it is **off by default**, because exceeding it blocks every payment for the merchant until the window ends. `perUser` keys on an HMAC-SHA-256 of the customer email, using `appKey` as the key, and falls back to the customer phone when no email is present; the value is trimmed and lowercased before hashing, and the scope is skipped when the request carries neither field. A customer who sends an email on one request and only a phone on the next occupies two buckets.

`perIpStatus` covers `GET /transactions/:ref`, which a checkout page polls while it waits for the gateway. It keys on the same resolved client IP as `perIp` but counts into its own bucket, so polling never exhausts the payment budget: at the default of 3600 per hour, one request per second stays inside it, and behind a NAT address every client on it no longer spends from the payment allowance. Lower the limit when the checkout polls slowly, raise `windowSeconds` to spread the same budget over longer sessions, or set `perIpStatus.enabled` to `false` to leave status lookups unlimited.

`security.collectMetadata` set to `false` drops `CaptureRequestMetadata` from the payment pipeline and stops the callback handler from writing to `sisp_request_metadata`, so no IP, user agent, header, or device-fingerprint row is created. Leave it `true` unless a data-protection requirement says otherwise; the reconciliation and audit trails do not depend on it.

`security.metadataRetentionDays` defaults to `null`, meaning nothing purges `sisp_request_metadata` automatically. Set it to the number of days to keep, then run it with the `sisp prune-metadata` command or `sisp.pruneRequestMetadata()`. See [Security](07-security.md#request-metadata-retention).

`security.clientIp` resolves the address used for per-IP rate limits, the IP blacklist, and request metadata. Without it the package uses the adapter's `req.ip`, which behind a reverse proxy is the proxy's address unless the framework is told to trust it (`app.set('trust proxy', ...)` in Express, `trustProxy` in Fastify). When the resolver returns `null` or an empty string the package falls back to the adapter's `req.ip`; per-IP limits and blacklist checks are skipped only when that is empty too, instead of sharing one bucket.

## Reconciliation

```ts
transactionStatus: {
  url: 'https://comerciante.vinti4.cv/pos/transaction-status',
  portalId: '',
  portalPassword: '',
  timeoutSeconds: 10,
  reconciliationEnabled: false,
  reconcileAfterMinutes: 5,
  reconcileLimit: 50,
}
```

## Idempotency

```ts
idempotency: {
  enabled: true,
  requestKeys: ['idempotency_key', 'checkout_intent_id'],
}
```

The payment handler reads the first non-empty configured key from the request body. That key is stored in `sisp_payment_intents` and linked to the local transaction. Reposting the same checkout key reuses the same transaction instead of creating a duplicate.

Use one stable key per checkout intent. Do not use a timestamp as the idempotency key, because a new timestamp is generated on every click.

## Identifier generation

```ts
identifierGeneration: {
  maxAttempts: 5,
  collisionRetrySleepMs: 1000,
}
```

`merchantReference`, `merchantSession`, and retry attempts are protected by unique constraints. If a custom generator collides, the package retries with a new candidate until `maxAttempts` is reached. The default sleep is `1000` milliseconds, which is one second.

> SISP caps `merchantRef` and `merchantSession` at **15 characters**. Longer values are truncated by the gateway before it recomputes the request fingerprint, so the payment is rejected with `messageType=6 / Fingerprint Invalid` and the card page never loads. The built-in generators stay within 15 characters; keep any custom generator within the limit too.

Token requests need an exact width, not just the limit: for `sisp.tokens.enroll` and `sisp.tokens.cancel`, both generators must return exactly 15 characters with no leading or trailing spaces. The fingerprints of the SISP `A` and `C` responses join `merchantRef` and `merchantSession` with no separator, so with variable widths the pairs `('1', '23')` and `('12', '3')` would be signed as the same string. `enroll` refuses any other width with `InvalidTokenEnrollmentError` and `cancel` with `InvalidTokenCancellationError`, before either signs or stores anything. The built-in generators always return 15 characters.

Every pair a token request signs is claimed in `sisp_token_request_pairs`, one table with a single unique index on `(merchant_ref, merchant_session)` shared by enrollments and cancellations. `sisp.tokens.enroll` and `sisp.tokens.cancel` claim the pair in the same storage transaction that writes the `sisp_tokens` row, so when two requests draw the same pair at the same moment only one of them commits it; the other rolls back, draws a new pair through the retry above and throws `UnableToGenerateUniquePaymentIdentifiersError` once `maxAttempts` runs out. A pair stays claimed after its request is answered, so a cancellation never reuses the pair of an enrollment or of any earlier cancellation, of the same token or of another. Custom generators should still produce unique, high-entropy pairs: one based on the current second makes concurrent token requests spend their attempts on collisions and fail when they run out. The built-in generators combine the time in milliseconds with random characters and do not collide in practice.

## Extension points

| Key | Description |
|-----|-------------|
| `generators` | Replace `merchantReference`, `merchantSession`, or `timeStamp` factories |
| `pipelines.payment` | `(defaults) => pipes` to reorder, remove, or add payment pipes |
| `pipelines.callback` | Same for the callback pipeline. The defaults are `ResolveTransaction`, `ValidateFingerprint`, `SettleTotalReversal`, `EnsureCallbackMatchesTransaction`, `ApplyTransactionStatus`, `DispatchPaymentEvents`, in that order; pick pipes by `pipe.constructor.name` rather than by position |
| `onEventListenerError` | Receives errors thrown by event listeners, and nothing else |
| `onSideEffectError` | Stateful mode only. Receives errors from the audit side effects the package swallows: `create_invoice_stub`, `store_request_metadata`, `update_invoice_status`, `resolve_retry_availability`, `load_current_attempt`, `cancel_user_cancelled_transaction`, `fail_user_cancelled_token_enrollment`, `restore_user_cancelled_token_cancellation`. Stateless mode performs none of them, so it never fires |

```ts
const sisp = await createSisp({
  posId: process.env.SISP_POS_ID,
  posAutCode: process.env.SISP_POS_AUT_CODE,
  url: process.env.SISP_URL,
  appKey: process.env.APP_KEY,
  baseUrl: 'https://app.example.cv',
  database: { client: 'pg', connection: process.env.DATABASE_URL },
  generators: {
    merchantReference: () => `R${String(Date.now()).padStart(14, '0')}`,
  },
});
```

Custom generators may keep using date-based values. The package does not require a specific format, but identifiers must stay within SISP's 15-character limit and pass the database uniqueness checks within the configured retry limit. Give every custom `merchantReference` and `merchantSession` a fixed width, 15 characters like the built-in generators: the response fingerprints of token enrollment and cancellation concatenate `merchantRef`, `merchantSession` and the message id without separators, so identifiers of varying width let characters move between neighbouring fields while the signature still verifies.

## No database at all

`createSisp` still requires either `storage` or `database`; that check has not changed. If you already own transaction tables and want the gateway protocol handled without the package persisting anything of its own, use `createStatelessSisp` instead. See [Stateless Mode](13-stateless-mode.md).

**Next:** [Quick Start](03-quick-start.md)
