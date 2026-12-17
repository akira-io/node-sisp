# Transaction Management

## Querying transactions

```ts
const transaction = await sisp.models.transactions.findByRef('R20260612100000');
const items = await sisp.models.transactionItems.listByTransaction(transaction.id);
const attempts = await sisp.models.transactionAttempts.listByTransaction(transaction.id);
const logs = await sisp.models.transactionLogs.listByTransaction(transaction.id);
```

Every update appends a row to `sisp_transaction_logs` with the source (`callback`, `refund`, `cancel`, `retry`, `reconciliation`, `customer-data`, or `model`), the changed attributes, and old plus new values. Timestamp-only updates are ignored.

### Provider receipts

After a verified service-payment or recharge callback becomes the effective transaction result,
the provider receipt, when present, is available as `transaction.payload.client_receipt` on
hydrated transaction records. It is stored in the encrypted payload without a schema change.
Treat it as provider-supplied data: check that it is a string and render it as text, not HTML.
It is not available for old transactions that did not store it, or in stateless mode, where
the callback result remains the application's source.

## Listing transactions

`sisp.models.transactions.list()` returns hydrated records (the `amount` field derived from `amount_cents`, payload decrypted) bounded by the configured list limit and newest-first by default.

```ts
const recent = await sisp.models.transactions.list({ limit: 50 });

const failed = await sisp.models.transactions.list({ status: 'failed', limit: 20, offset: 0 });
const oldestFirst = await sisp.models.transactions.list({ order: 'asc' });
```

| Option | Default | Description |
|--------|---------|-------------|
| `status` | any | Filter by transaction status |
| `limit` | 100 | Bounded by the package list limit |
| `offset` | 0 | Pagination offset |
| `order` | `'desc'` | `'asc'` or `'desc'` by id |

Prefer `list()` over raw queries: a raw `select('*')` returns `amount_cents` without the hydrated `amount` and keeps the payload encrypted.

## Attempts

`sisp_transaction_attempts` stores every payment request submitted to SISP. The parent transaction keeps the current effective state. Attempts keep the per-submission state.

```ts
const attempts = await sisp.models.transactionAttempts.listByTransaction(transaction.id);
const current = attempts.find((attempt) => attempt.superseded_at === null);
```

The first payment creates attempt `1`. A retry marks the current attempt as superseded, creates the next attempt, and rotates `merchantSession`. The `merchantRef` stays stable so reconciliation still points to the same merchant transaction.

Late callbacks are matched to attempts, not only to the parent transaction. A completed callback from an old attempt updates the parent transaction. A failed callback from an old superseded attempt stays on that attempt and does not overwrite the active retry.

### Service payment and recharge references

A service payment (`transactionCode` `2`) requires an `entityCode` of exactly 5 digits and a
`referenceNumber` of exactly 9 digits. A phone recharge (`transactionCode` `3`) carries the phone
number to recharge in `referenceNumber`. Both fields are optional on a recharge; when sent, they
hold digits only, at most 5 for `entityCode` and at most 9 for `referenceNumber`, the N5 and N9
fields of the SISP request dictionary. Either rule failing answers 422 with a message per field.
The transaction stores the value as it was sent, without padding, and a retry sends and signs
that same value, read back from the stored request when the column is empty. A retry whose stored
value breaks the rule answers 422 instead of sending the payment without it. Any other code stores
either field only when it has exactly 5 or 9 digits.

### Reporting the requested payment operation

A service payment (`transactionCode` `2`) and a phone recharge (`transactionCode` `3`) share
their codes with the tokenised variants. The code alone does not name the operation.
`resolvePaymentOperation(transactionCode, tokenPresent)` uses both: token presence selects the
token purchase (`6`), the token service payment (`2`), or the token recharge (`3`). It returns a
`PaymentOperationKind` value, or `null` when the pair names no payment operation: code `6`
without a token, code `1` with one, or any other code. Each helper below returns a
`PaymentOperation` with that value in `kind`.

The transaction row stores `tokenized`, a boolean that is `true` when the original request
carried a token. The token value itself is never written to a plaintext column: it stays inside
the encrypted request payload, where a retry reads it back. A payment made with a stored token
(`sisp.tokens.pay`, below) keeps no token in its payload at all: the row records `token_id`
instead. `transactionPaymentOperation(transaction)`
reads the stored code and the flag, and returns `null` when the row has no transaction code.
Rows written before migration `0010_add_transaction_tokenized` keep `tokenized: false` even when
their request carried a token, and SQL cannot backfill them because the token sits in the
encrypted payload. For those rows `transactionPaymentOperation` also recognises a non-empty
`token` on the stored request payload, so prefer it over filtering the column when older rows
matter.
`paymentAttemptOperation(attempt)` reads the original request saved on that attempt.
`paymentRequestOperation(request)` does the same for a request that has not been stored yet.
None of the three returns the token value.

```ts
import {
  paymentAttemptOperation,
  paymentRequestOperation,
  resolvePaymentOperation,
  transactionPaymentOperation,
} from '@akira-io/sisp';

resolvePaymentOperation('2', true); // 'token-service-payment'
resolvePaymentOperation('2', false); // 'service-payment'

const operation = transactionPaymentOperation(transaction);
const attemptOperations = attempts.map(paymentAttemptOperation);

// In stateless mode, save this summary when you build the outbound request.
const requested = paymentRequestOperation(paymentRequest);
```

`paymentAttemptOperation` returns `null` when the original request details are unavailable,
which includes every attempt of a stored token payment, since its payload has no `token` field.
That is different from `tokenized: false`, which means the stored request had an empty token field.
Use `transactionPaymentOperation` for stored token payments.
These helpers describe what the merchant requested. They do not verify a callback or settle a
payment.

## Retry

Failed payments can be retried through a signed URL that expires after 30 minutes:

```ts
const url = sisp.signedRetryUrl(transaction.id);
```

`GET` renders the payment form again without touching the transaction; the gateway callback for that submission is still accepted because a failed attempt only counts as processed for the same gateway transaction id. `POST` resets it to pending, creates a new attempt, rotates the `merchantSession`, stores the currency it signs, clears the gateway response fields, and renders a freshly signed form. A transaction saved with an empty currency, which earlier versions allowed, is signed with the point of sale currency on both methods, but only `POST` writes that currency to the row the callback is matched against, so retry such a transaction with `POST`. Signed retry URLs are single-use (the `jti` nonce is consumed on the first request, GET or POST), so generate a new URL per retry. Retry is refused when `allowRetry` is off, the transaction is not failed, or 3D Secure data is missing while `is3DSec` is `'1'`.

A failed payment made with a stored token (`sisp.tokens.pay`) keeps no token in its payload, so its retry opens the token named by `token_id` from `sisp_tokens` and applies the checks of `pay` again under the row lock. It checks that the token belongs to the point of sale of the credentials the instance signs with, as `pay` does, and that it is `active`; the owner is the one recorded on the token row, since the retry URL is signed and carries no owner. It checks the limits with the amount of the transaction: limit date in Cape Verde, number of payments, total amount and minimum amount. A token cancelled, past its limit date, out of payments or out of total amount since the first attempt, below its minimum, or of another point of sale than the one now configured refuses the retry, on `GET` and `POST`, with `409` and the message of `StoredTokenUnavailableError` or `StoredTokenLimitExceededError`, before any attempt is written; the callback result then reports `allowRetry: false` and no `retryUrl`. The retried form carries the token for the gateway only, and the new attempt payload holds no token. Rows with a raw token in their payload and no `token_id`, written before stored token payments, retry with that token as before. A `tokenized` row with neither a token in its payload nor a `token_id` is refused the same way, with `StoredTokenUnavailableError` (`tokenId` `0`), instead of being signed without a token.

When a failed transaction has no attempt row because it predates the attempts migration, the retry flow backfills attempt `1` first. Concurrent retry requests tolerate the unique-constraint race and continue with the attempt created by the other request.

## Cancel

```ts
await sisp.cancel(transaction, 'changed_mind');
const url = sisp.signedCancelUrl(transaction.merchant_ref);
```

Allowed from `pending` and `failed`. Sets `cancelled_at`, records the reason, and emits `transaction:cancelled`. The signed route redirects to the result page.

## Stored token lifecycle

A vinti4 token goes through four steps, all on the server:

1. `sisp.tokens.enroll` signs an enrollment request (code `5`). SISP answers `A` on `/tokens/callback`, and the row becomes `active` with the token encrypted.
2. `sisp.tokens.pay` signs a payment `6`, `2` or `3` with that token. SISP answers `B` on `/callback`, which completes the transaction and counts it against the limits of the token.
3. A failed payment retries through `signedRetryUrl`, which reads the token again and checks it is still usable.
4. `sisp.tokens.cancel` signs a cancellation request (code `7`). SISP answers `C` on `/tokens/callback`, and the row becomes `cancelled` with the token deleted.

Outside `sisp_tokens`, where it is stored encrypted, the token only appears in the auto-submitting forms posted to SISP. Events, token summaries and the transaction and attempt payloads of these payments never hold it.

## Token enrollment

`sisp.tokens` enrolls a card for later token payments (vinti4, transaction code `5`).

```ts
const request = await sisp.tokens.enroll({ ownerReference: 'customer-42', minimumAmount: '25.00' });
const summary = await sisp.tokens.find(id);
const owned = await sisp.tokens.listByOwner('customer-42', { limit: 50 });
const next = await sisp.tokens.listByOwner('customer-42', { limit: 50, afterId: owned.at(-1)?.id });
```

`enroll` validates the input, writes a `pending` row in `sisp_tokens` and returns the signed gateway request. Its `urlMerchantResponse` points at `/tokens/callback`, not at the payment callback. Post that request to the gateway as you would a payment form. `find` and `listByOwner` return `TokenSummary` objects for the credentials of the instance and never include the token itself.

SISP answers on `/tokens/callback`. The pipeline checks the fingerprint first and only then touches the database. A verified `A` response with `merchantResp` `'0'` activates the row: the token is stored encrypted, and the description, card last four digits, maximum amount, maximum number of transactions and limit date are recorded. The maximum amount is stored in cents with any half cent dropped (`1000.555` becomes `100055`), as the SISP Java example truncates it. The maximum amount and number of transactions are indicative: SISP is the authority on them and enforces them at payment time (see [Security](07-security.md#token-storage-and-enrollment-verification)). An `A` response whose fields fall outside the protocol (a token that is not nine digits, a PAN shorter than four characters, a timestamp other than `yyyy-MM-dd HH:mm:ss`, a limit date that is not a `yyyy-MM-dd` calendar date, a maximum amount or transaction count in another shape) is rejected with `malformed_token_callback` before its fingerprint is checked. A `merchantResp` other than `'0'` on an `A` response is rejected with `unexpected_merchant_response`. A verified `6` response fails the row. A request the user abandoned (`UserCancelled`) fails the pending row with `user_cancelled` and redirects to `redirectUrl`. A POST that carries both `messageType` and `resultFingerPrint` is always a gateway response: it runs the pipeline, and a `UserCancelled` flag on it, in the query or in the body, is ignored.

| Event | When | Payload |
|-------|------|---------|
| `token:enrolled` | The row became `active` | `{ token: TokenSummary, reason: null }` |
| `token:enrollment-failed` | The row became `failed` | `{ token: TokenSummary, reason }` |
| `token:callback-rejected` | The callback was refused | `{ reason, merchantRef, merchantSession }` |

`token:callback-rejected` means the callback changed nothing, for enrollment and cancellation alike. Its `reason` is one of `invalid_callback_fingerprint`, `malformed_token_callback`, `unsupported_token_callback`, `unexpected_merchant_response`, `unknown_token_request`, `callback_replayed` and `callback_details_mismatch`; the last two fire once a row exists. It never carries the token or the payload.

`token:enrollment-failed` means the row became `failed`. Its `reason` is the gateway `errorCode` of a `6` response (`gateway_error` when that code is empty), `token_already_enrolled`, or `user_cancelled`.

The reasons new with this flow are `unknown_token_request`, `token_already_enrolled`, `unsupported_token_callback`, `malformed_token_callback` and `unexpected_merchant_response`; `user_cancelled` already existed for payments.

If the issued token is already active on another row of the same point of sale, the new row fails with `token_already_enrolled` and the active row is left alone. A unique-constraint race between two callbacks settles the same way.

`sisp.forCredentials(...).tokens.enroll` throws `TokenCredentialsError` only when the scoped `posId` or `posAutCode` differs from the default credentials of the instance; other fields, such as `url` or `sandbox`, do not trigger it. It refuses those cases because the token callback verifies with the default credentials and could never activate the row. Enroll through the default instance; `find` and `listByOwner` still work on a scoped instance.

## Token cancellation

```ts
const request = await sisp.tokens.cancel(id, 'customer-42');
```

`cancel` locks the row and requires it to exist, to belong to the point of sale of the instance, to have the given `ownerReference` (compared after trimming, as `enroll` stores it) and to be `active`, or `cancelling` with an `updated_at` older than `tokens.staleCancellationMinutes` (see below); otherwise it throws `StoredTokenUnavailableError` and writes nothing. It opens the stored token, signs a request with transaction code `7`, an amount of `0` and the token at the end of the fingerprint, moves the row to `cancelling` and records the cancellation `merchantRef` and `merchantSession`. The cancellation pair is claimed in `sisp_token_request_pairs` in the same transaction, so a pair already signed by any enrollment or any earlier cancellation, of this token or another, is refused, and so is the enrollment pair of any row; the transaction rolls back and the generators run again, up to `identifierGeneration.maxAttempts`, ending in `UnableToGenerateUniquePaymentIdentifiersError`. Otherwise a replayed `6` for an earlier cancellation would return the new one to `active`, and a concurrent enrollment signing the same pair could have its error response fail the wrong request. Post the returned request to the gateway as you would a payment form; its `urlMerchantResponse` points at `/tokens/callback`. The returned `PaymentRequest` carries the token in clear text in its `token` field, because SISP requires it in the form: render it into the auto-submitting form and nothing else, never log it and never persist it. Without a current encryption key it throws `TokenEncryptionKeyMissingError` before reading the row, and on a scoped instance with other credentials it throws `TokenCredentialsError`, as `enroll` does.

SISP answers on `/tokens/callback` with the same order as enrollment: fingerprint first, database after. A `C` response is verified with the cancellation fingerprint and must carry `merchantResp` `'0'` (`unexpected_merchant_response` otherwise), a message id of at most 20 characters and a `yyyy-MM-dd HH:mm:ss` timestamp (`malformed_token_callback` otherwise). A `C` resolves only by the cancellation identifiers, an `A` only by the enrollment identifiers, and a `6` tries the enrollment identifiers first and then the cancellation ones. A `C` whose identifiers match only an enrollment is rejected with `callback_details_mismatch`; identifiers that match nothing give `unknown_token_request`. SISP manuals disagree on the message type of a successful cancellation; the package follows MOP021 and the Java example, so a `B` on `/tokens/callback` stays `unsupported_token_callback`.

A verified `C` is authoritative: on a `cancelling` row, or on an `active` row whose current cancellation pair is the one of the response (a `6` or a user cancellation returned it to `active` first), it sets the row to `cancelled`, deletes the token and its hash (`token` and `token_hash` become `null`), records `cancelled_at` and the message id, and emits `token:cancelled`. On a `cancelling` row, a verified `6` returns the row to `active`, because the token stays valid at SISP, records the message id and emits `token:cancellation-failed` with the gateway `errorCode` (`gateway_error` when empty). A request the user abandoned (`UserCancelled`) returns the row to `active` and emits `token:cancellation-failed` with `user_cancelled`. A `C` for a row already `cancelled`, a `6` for a row that is no longer `cancelling`, and any response for a `pending` or `failed` row are `callback_replayed`, and a row of another point of sale is `callback_details_mismatch`. A `UserCancelled` request carries no fingerprint, so a forged one that names the cancellation identifiers and arrives before the genuine `C` returns the row to `active` for a while; the genuine `C` still cancels it when it arrives, because a verified `C` is authoritative and a signed response is never read as a user cancellation. If SISP never sends that `C`, the row stays `active` while the token may already be cancelled at SISP; calling `cancel` again signs a new cancellation.

| Event | When | Payload |
|-------|------|---------|
| `token:cancelled` | The row became `cancelled` | `{ token: TokenSummary, reason: null }` |
| `token:cancellation-failed` | The row went back to `active` | `{ token: TokenSummary, reason }` |

A `cancelling` row cannot be cancelled again while its cancellation is recent: `cancel` throws `StoredTokenUnavailableError` until a response settles it. If SISP never answers and the user never comes back, the row stays `cancelling`; once its `updated_at` is older than `tokens.staleCancellationMinutes` (30 by default), `cancel` signs a new request with a new cancellation pair. A late `C` for the abandoned pair then matches no request and is rejected with `unknown_token_request`; the `C` for the new pair settles the row. If SISP had in fact already cancelled the token under the abandoned pair, its late `C` is still rejected with `unknown_token_request`, the new request is answered with a `6`, and the row returns to `active` with a token SISP no longer accepts: the integrator sees `token:cancellation-failed`, and the next payment with that token will be refused by SISP. Once cancelled, the same card can be enrolled again, since the cleared hash no longer blocks it as `token_already_enrolled`.

`SUCCESS_MESSAGE_TYPES` and `isSuccessMessageType` cover only the payment message types (`8`, `P`, `M`, `B`) and the reversal types (`10`, `?`); they are not proof of payment. Token request and cancellation (`A`, `C`) live in `TOKEN_LIFECYCLE_MESSAGE_TYPES`, checked by `isTokenLifecycleMessageType`, and `MerchantResponse` holds the `merchantResp` values (`Approved: 'C'`, `TokenApproved: '0'`). `mapTransactionStatus('A')` and `mapTransactionStatus('C')` return `pending` because no payment outcome is established.

## Paying with a stored token

```ts
const { transaction, paymentRequest } = await sisp.tokens.pay({
  tokenId: id,
  ownerReference: 'customer-42',
  amount: '25.50',
  items: [{ product_name: 'Subscription', quantity: 1, unit_price: '25.50', total_price: '25.50' }],
  customer_email: 'client@example.cv',
  request,
});
```

`pay` charges an `active` token from the server. The input takes the fields of a payment form body (`amount`, `items`, `currency`, `locale`, the `customer_*` fields that 3-D Secure needs, and `entityCode` and `referenceNumber` for a service payment or a recharge, under the rules of [Service payment and recharge references](#service-payment-and-recharge-references)) plus `tokenId`, `ownerReference`, an optional `transactionCode` and an optional `request`. `transactionCode` is `'6'` (token purchase, the default), `'2'` (token service payment) or `'3'` (token recharge). A token pays only in the currency of the point of sale (the `currency` of the credentials, `132` for CVE by default): a `currency` in the input that differs from it is refused with `InvalidStoredTokenPaymentError`, even when `paymentValidation.allowedCurrencies` lists it, and a `currency` that is omitted, `null` or empty is signed as that currency. The token never comes from the input: a `token` or `tokenId` field in a payment form body is refused, and a `token` field in this input is refused the same way.

`pay` works in this order, and writes nothing until the last step:

1. It requires a current encryption key (`TokenEncryptionKeyMissingError`).
2. It validates the payment with the rules of `POST /payment` and throws `InvalidStoredTokenPaymentError`, whose `errors` uses the same keys as the HTTP 422 response.
3. It locks the token row and throws `StoredTokenUnavailableError` when the token is unknown, belongs to another point of sale or to another `ownerReference` (compared after trimming), or is not `active`. A `cancelling` token is refused too.
4. It checks the limits SISP sent when the token was enrolled and throws `StoredTokenLimitExceededError`, whose `limit` names the one that failed:
   - `limit-date`: the limit date is before today. The date is read in Cape Verde (`Atlantic/Cape_Verde`), and the limit date itself is still accepted.
   - `max-transactions`: the payments already counted reach the maximum number of payments.
   - `max-amount`: the amount already counted plus this one exceeds the maximum total amount.
   - `minimum-amount`: this amount is below the minimum amount of the enrollment.
5. It opens the token and runs the payment pipeline with it, the same pipeline as `POST /payment`, including your `pipelines.payment` customizers.

The payments that count are the transactions of that token that are `completed` or `refunded`. A pending payment reserves nothing, so two payments started together can both pass the local check. These checks only avoid requests that SISP would refuse anyway; SISP enforces the limits at payment time and is the authority on them.

With `request` (the `HttpRequestInfo` of the request your server is handling), the blacklist and the rate limits apply to it, as for `POST /payment`, and the request metadata is recorded, with the payment fields as its body; the `security.clientIp` resolver applies to it. Without `request`, the payment is one the merchant starts on its own (MOP021 p.10), so the blacklist, the rate limits and the request metadata are skipped. The payment pipes you add through `pipelines.payment` still run, and without `request` they receive a synthetic request: an empty `ip`, `method` and `path`, empty `headers` and `query`, and the payment fields as `body`. Those pipes see the token in clear text, in `context.data.token` and, once the request is built, in `context.paymentRequest.token` and in the request fingerprint `context.paymentRequest.fingerprint`, which hashes it: never log, emit or store either from a pipe.

The transaction is `pending`, with `tokenized: true` and `token_id` set to the token id. Neither the transaction payload nor the attempt payload holds the token or the request fingerprint, which hashes the token (see [Security](07-security.md#transaction-outputs)). The returned `paymentRequest` carries the token in clear text in its `token` field, because SISP requires it in the form: render it into the auto-submitting form and nothing else, never log it and never persist it. SISP answers on `/callback` like any payment: a verified `B` completes the transaction, which then counts for the token. A `B` is verified with the callback formula or with the `B` formula of the SISP Java example (see [Security](07-security.md#fingerprints)). A failed payment retries as described in [Retry](#retry). On a scoped instance whose `posId` or `posAutCode` differs from the default credentials, `pay` throws `TokenCredentialsError`, as `enroll` does.

## Token lifecycle messages on the payment callback

The payment callback keeps rejecting `A` and `C` message types with `unsupported_token_lifecycle` after the fingerprint check (`verified: false`, `status: null`). Those messages change no transaction, attempt or invoice, emit no payment or verified-callback event, and consume no stateless correlation record. The payment builder, HTTP payment forms and retries also reject transaction codes `5` and `7`. When supplied, `transactionCode: '5'` or `'7'` causes the same rejection, including for error callbacks; the field is not covered by the callback fingerprint and only rejects an unsupported operation, never authorizes payment.

## Refund

```ts
await sisp.refund(transaction).full().reason('customer_request').process();
await sisp.refund(transaction).amount(500).process();
```

These methods **prepare and record a reversal locally**. They do not submit it to SISP or return funds. Only `completed` transactions are eligible, and prepared requests reserve the corresponding amount against the locally tracked balance. Each request uses a signed version 2 reversal (total operation `4`, partial `8`) and is kept in the encrypted payload with `submissionStatus: 'not_submitted'`. The original payment stays `completed`, its refund timestamp does not change, and `transaction:refund-prepared` replaces the previously misleading `transaction:refunded` notification for this path. The HTTP route returns `refundStatus: 'not_submitted'` and `success: false`: the local request was prepared, but the refund did not occur.

Submitting the prepared request is the integrator's job. When SISP answers it with a verified total reversal (`messageType` `10`), the stateful callback pipeline correlates the answer with the prepared total request through the signed `merchantRef` and `merchantSession`, moves the transaction to `refunded`, sets `refunded_at`, marks the entry `submissionStatus: 'confirmed'`, and emits `transaction:refunded` with the prepared amount and reason. It never emits `payment:completed` for a reversal. A reversal with no prepared total request is rejected with `unmatched_reversal_callback`; a repeated one with `callback_replayed`. See the [callback pipeline](04-payment-flow.md#callback-pipeline-post-callback).

Partial refund results (`messageType` `?`, operation `8`) are still rejected with `unsupported_reversal_callback`: the security protocol's success table does not list `?`, and settling a partial needs the gateway's refund history. Stateless mode rejects every reversal result with the same reason, because it keeps no prepared request to correlate with. The exported `mapTransactionStatus` helper leaves reversal results pending because their message type alone does not identify a confirmed refund.

Over HTTP, `POST /refund/:transaction` is denied unless the adapter receives an `authorizeRefund` hook, which runs after the per-IP rate limit so an unauthorized caller still spends from the bucket. `sisp.handlers.handleRefund` denies too when called without an `authorize` argument. The `amount` must be a plain decimal with at most two places; `reason` is capped at 255 characters.

Gateway refund history is not available in the SDK. See the [refund history verification checklist](refund-history-verification.md) for the evidence required before adding it.

## Reconciliation

For pending transactions whose callback never arrived, SISP offers a POS transaction-status API authenticated with portal credentials:

```ts
const status = await sisp.queryTransactionStatus('R20260612100000');
await sisp.reconcileTransactionStatus(transaction);

const result = await sisp.reconcilePending({ limit: 50 });
// { skipped: false, checked: 12, reconciled: 9 }
```

`reconcilePending` targets pending transactions older than `reconcileAfterMinutes`, oldest first, capped at `reconcileLimit`. A pending transaction stays eligible even if an unrecognized callback `messageType` was recorded. The callback code is retained.

The built-in status client confirms an outcome only when the gateway returns a boolean `transactionSuccess` and `result: true`. Missing or ambiguous responses leave the transaction pending. Custom drivers report confirmation through the typed `result` and `transactionSuccess` fields; their `raw` object is diagnostic data. The batch count includes only transitions that the batch saved, not transactions finalized by callbacks or another run during the lookup.

On a confirmed transition to completed or failed, both reconciliation methods emit `transaction:reconciled` after the transaction and invoice changes commit. The event has no callback payload because it came from a status lookup. Subscribe to it alongside `payment:completed` if your app fulfills orders in response to SDK events. Fulfillment should be idempotent by merchant reference because a callback can still arrive later. Repeat status checks do not re-emit a reconciliation event for a finalized transaction.

Events are in-process, not durable webhooks. If you use a separate CLI or cron process, its events do not reach listeners in your app process. Schedule reconciliation in the process with your listeners, or read the persisted status after the CLI runs:

```bash
npx sisp reconcile-pending --older-than 5 --limit 50 --force
```

## Multi-merchant scoping

```ts
const scoped = sisp.forCredentials({ posId: '70001', posAutCode: 'other-code', sandbox: true });

scoped.payment().amount(1000).build();
await scoped.queryTransactionStatus('R1');

const { transaction } = await scoped.handleCallback(payload);
```

The scoped facade shares the database and the event emitter but signs and validates everything with the given credentials.

**Next:** [Adapters](06-adapters.md)

### Dynamic Currency Conversion metadata

Callbacks may carry optional Dynamic Currency Conversion (DCC) information.
The SDK exposes it as `payload.dcc` in callback results and events. For a
completed purchase, the stateful SDK retains it as `unverified_dcc` in the
transaction payload. Missing or invalid fields on a selected conversion produce
`status: 'incomplete'`; they do not change the payment verdict.

DCC information always has `verified: false`: it is not covered by the callback
fingerprint, even if the purchase callback itself is verified. Confirm the
conversion through an authoritative source before using it on a receipt or as
evidence of the cardholder's choice. Do not use it to calculate settlement.
