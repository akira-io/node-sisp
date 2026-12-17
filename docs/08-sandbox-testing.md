# Sandbox and Testing

## Sandbox mode

With `sandbox: true` (or `driver: 'sandbox'`) the payment form posts to the local `/sandbox` route instead of the real gateway. Because that route completes any pending transaction with a correctly signed callback, `createSisp` and `createStatelessSisp` refuse `sandbox: true` when `NODE_ENV` is `production` unless `allowSandboxInProduction: true` is set. Given a `status`, that route answers with an auto-submitting form carrying the callback for that outcome, so the whole flow (payment, gateway, callback, events, invoice) runs end to end with zero SISP credentials. Without one it asks which outcome to produce.

## Choosing an outcome

Posting to `/sandbox` without a `status` renders an outcome chooser: the request identifiers
(`merchantRef`, `merchantSession`, `amount`) and one button per outcome. Each button re-posts to
`/sandbox` with `status` filled in, and from there the route behaves as it always has, auto-submitting
the callback. Pass `status` explicitly to skip the screen, which is what automated suites should do.

| Status | messageType | Result |
|--------|-------------|--------|
| `success` | `8` | completed |
| `failed` | `6` | failed, posted as a real error callback (`merchantRespErrorCode`, `merchantRespErrorDescription`, `merchantRespErrorDetail`, `merchantRespAdditionalErrorMessage`, `languageMessages`, no amount) |
| `cancelled` | none | the gateway's cancellation post: `merchantRef`, `merchantSession`, `UserCancelled=true`, no message type and no fingerprint |
| `tampered` | `8` | a purchase callback whose `resultFingerPrint` is invalid, so the verifier rejects it |
| `service-payment` | `P` | signed service payment callback; pass this status explicitly |

The decline defaults to the only pair observed from the production gateway
(`F` / `FALHA NA AUTENTICACAO CLIENTE`). Override any of `errorCode`, `errorDescription`,
`errorDetail` and `additionalErrorMessage` from the chooser's text fields, from the request body, or
from the third argument of `generateSandboxPayload`. There is no documented catalogue of SISP error
codes, so nothing else is invented here.

`cancelled` and `tampered` are outcomes of the route, not callback payloads: a cancellation has
nothing to sign and a tampered callback is a broken signature over a normal one. Asking
`generateSandboxPayload` for either throws rather than returning a successful payment.

An unknown status now returns HTTP 400 from `/sandbox` and throws in
`generateSandboxPayload`. If a test relied on the old fallback to a successful service
payment, pass `service-payment` explicitly. This does not change how real callbacks are handled.

A success callback echoes the `entityCode` and `referenceNumber` of the request in
`merchantRespEntityCode` and `merchantRespReferenceNumber`, blank when the request sent none, so a
sandbox service payment or recharge passes the [reference check](07-security.md#service-payment-references-in-the-callback).
The sandbox signs the request `timeStamp` as the callback timestamp, so a custom `generators.timeStamp`
that does not produce `yyyy-MM-dd HH:mm:ss` fails that check.

Suites written against an earlier version post to `/sandbox` without a status and expect the callback
to be submitted for them. Add `status: 'success'` to keep that behaviour.

### Token enrollment in the sandbox

A request with transaction code `5`, such as the one `sisp.tokens.enroll` returns, auto-submits to `/tokens/callback` instead of the payment callback. `success` answers with a signed `A` response (`merchantResp` `'0'`, a random nine digit token, a limit date one year ahead), `failed` with a signed `6` response, `cancelled` with `UserCancelled`, and `tampered` with an `A` response whose fingerprint is invalid. `service-payment` does not apply to an enrollment and answers HTTP 400. The token only appears in the auto-submitting form.

### Token cancellation in the sandbox

A request with transaction code `7`, such as the one `sisp.tokens.cancel` returns, also auto-submits to `/tokens/callback`. `success` answers with a signed `C` response (`merchantResp` `'0'`, `merchantRespPurchaseAmount` `'0'`), `failed` with a signed `6` response, `cancelled` with `UserCancelled`, and `tampered` with a `C` response whose fingerprint is invalid. `service-payment` answers HTTP 400, as for an enrollment. The chooser page drops the `token` field of the request, so the stored token never comes back in a sandbox page.

### What the sandbox cannot prove

The sandbox signs callbacks with `generateCallbackFingerprint`, the same function the verifier
validates them with. It is consistent with itself by construction, so a green suite says your
integration handles the callbacks this package produces, not that the package matches the gateway.
Protocol conformance is only established against the real gateway.

Generate payloads directly when testing your own callback handling:

```ts
const payload = sisp.generateSandboxPayload(
  { amount: 1500, merchantRef: 'R1', merchantSession: 'S1' },
  'failed',
  { errorCode: 'F', errorDescription: 'FALHA NA AUTENTICACAO CLIENTE' },
);

await sisp.handleCallback(payload);
```

## Testing your integration

Use an in-memory SQLite database per test, real pipelines, no mocks:

```ts
import { beforeEach, afterEach, expect, it } from 'vitest';
import { createSisp, type Sisp } from '@akira-io/sisp';

let sisp: Sisp;

beforeEach(async () => {
  sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'test-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });
});

afterEach(() => sisp.destroy());

it('completes sandbox payments', async () => {
  await sisp.models.transactions.create({
    merchantRef: 'R1',
    merchantSession: 'S1',
    amount: 1500,
  });

  const payload = sisp.generateSandboxPayload({
    amount: 1500,
    merchantRef: 'R1',
    merchantSession: 'S1',
  });

  const { transaction } = await sisp.handleCallback(payload);

  expect(transaction.status).toBe('completed');
});
```

## Production verification checklist

The local sandbox tests your application without contacting the gateway. A green
local run does not prove that a merchant's gateway credentials, callbacks, or
enabled operations work in the official SISP test environment.

1. Pin the exact package version and apply migrations before startup when using
   stateful storage. Run CI against the database engine and adapter you plan to
   deploy. See the [adapter test matrix](12-storage-adapters.md).
2. Use credentials and URLs issued for the merchant's **official test environment**.
   Turn off the package's local sandbox for this check. Keep test credentials
   separate from production credentials. Confirm the callback can reach the app.
3. Verify approved and declined checkouts, customer cancellation, repeated
   callbacks, and a lost callback recovered by a provider status lookup.
   Confirm fulfillment happens only once and that declines do not fulfill orders.
4. Test any additional operations the merchant will expose. Local refund
   preparation does not return money, and local history is not gateway refund
   history. See [transaction management](05-transaction-management.md#refund).
5. Verify which merchant checks SISP requires for go-live, including any
   settlement file or receipt requirements that apply. Record the tested
   package version, adapter, operations, and results without including
   credentials or customer data.

**Next:** [API Reference](09-api-reference.md)
