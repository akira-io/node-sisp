# Gateway refund history verification

This is a contributor checklist for [issue #154](https://github.com/akira-io/node-sisp/issues/154), not an SDK feature. The SDK can prepare a refund locally but cannot confirm gateway refund history or a remaining refundable balance. A payment status lookup does not answer those questions.

## Confirm the protocol

Record the official specification revision and the relevant sections before choosing a driver or adding API types. Do not commit non-public documents or captures.

| Evidence | What to verify |
|----------|----------------|
| Request | Official test operation, endpoint, method, merchant authorization and required original-payment identifiers. Confirm whether separate permission or terminal enablement is required. |
| Response trust | Document how the gateway authenticates the response and which fields the verification covers. If it uses a signature, verify the exact algorithm, signed fields and byte encoding against provider-issued examples. |
| Correlation | Determine how the response identifies the merchant terminal and original payment. Acceptance requires a positive match to the lookup, not just a successful transport response. |
| Refund amounts | Confirm currency, precision, whether each amount is per entry or cumulative, and how a confirmed total reversal is represented. Confirm whether refundable balance is returned; do not calculate it unless the provider contract defines the applicable amounts. |
| Completeness | Confirm documented entry states, stable identifiers, duplicate behavior, and any pagination or history window. Determine what distinguishes an authoritative empty result from an incomplete or unavailable result. |

## Verify in the official test environment

Use a merchant approved for refund-history testing and separate test credentials. Prepare the scenarios through the provider-approved workflow using test transactions. The history lookup itself must stay read-only. Record the document revision, test date, scenarios and observed outcomes. Keep secrets, authentication material and customer data out of source control and pull requests.

| Scenario | Acceptance criterion |
|----------|----------------------|
| No refunds | An authenticated, correlated, complete response reports an empty history. An unavailable result is not treated as empty. |
| Partial then full refund | The lookup reports confirmed entries, including a refund made outside the SDK. Preparing a refund locally does not add an entry. A balance is reported only when supported by the verified contract. |
| Duplicate or incomplete history | Repeated entries do not inflate totals. Missing pages or an ambiguous operation state do not produce a confirmed balance. |
| Untrusted or unrelated response | Authentication failures, mismatched terminal or original payment, unexpected currency, and malformed or unknown responses never produce a confirmed history or balance. |
| Temporary failure | Timeout and service unavailability remain distinguishable from an authenticated empty history. Never retry by submitting a refund. |
| No local side effects | Compare persisted payment and invoice state before and after successful and failed lookups. No state changes and no payment or refund event are permitted. |

After confirming the wire contract, add synthetic regression fixtures derived from verified field rules. Label them as synthetic. Enable a built-in gateway driver only after the official test scenarios pass. Keep gateway refund history separate from reversal callback settlement ([issue #115](https://github.com/akira-io/node-sisp/issues/115)).
