import { expect, it, vi } from 'vitest';
import { CallbackContext } from '../../src/application/pipelines/callback/callback-context';
import { ValidateFingerprint } from '../../src/application/pipelines/callback/pipes/validate-fingerprint';
import { VerifyFingerprint } from '../../src/application/pipelines/callback/stateless/pipes/verify-fingerprint';
import { StatelessCallbackContext } from '../../src/application/pipelines/callback/stateless/stateless-callback-context';
import { StaticCredentialsResolver } from '../../src/core/contracts/credentials-resolver';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { callbackPayloadFrom } from '../../src/domain/value-objects/callback-payload';
import { sispCredentials } from '../../src/domain/value-objects/sisp-credentials';

vi.mock('../../src/infrastructure/fingerprints/callback-fingerprint', () => ({
  validateCallbackFingerprint: () => true,
  verifiedCallbackPayload: (_token: string, payload: unknown) => payload,
}));

const credentials = new StaticCredentialsResolver(
  sispCredentials({ posId: 'fixture', posAutCode: 'synthetic', currency: '132' }),
);

it.each([
  { messageType: '10', transactionCode: '1' },
  { messageType: '10', transactionCode: '8' },
  { messageType: '?' },
  { messageType: '6', transactionCode: '8' },
])('stops authenticated non-total reversal results before payment state handling ($messageType)', async (fields) => {
  const next = vi.fn(async () => {});
  const stateful = new CallbackContext(callbackPayloadFrom(fields));

  await new ValidateFingerprint(credentials).handle(stateful, next);

  expect(next).not.toHaveBeenCalled();
  expect(stateful.failureReason).toBe(CallbackRejectionReasons.UnsupportedReversal);
  expect(stateful.transactionStatusPropagated).toBe(false);
});

it.each([
  { messageType: '10', transactionCode: '4' },
  { messageType: '10' },
])('hands an authenticated total reversal to the next stateful pipe ($transactionCode)', async (fields) => {
  const next = vi.fn(async () => {});
  const stateful = new CallbackContext(callbackPayloadFrom(fields));

  await new ValidateFingerprint(credentials).handle(stateful, next);

  expect(next).toHaveBeenCalledOnce();
  expect(stateful.failed()).toBe(false);
});

it.each([
  { messageType: '10', transactionCode: '4' },
  { messageType: '10' },
  { messageType: '?' },
  { messageType: '6', transactionCode: '8' },
])('keeps rejecting every reversal in stateless mode ($messageType)', async (fields) => {
  const next = vi.fn(async () => {});
  const stateless = new StatelessCallbackContext(callbackPayloadFrom(fields));

  await new VerifyFingerprint(credentials).handle(stateless, next);

  expect(next).not.toHaveBeenCalled();
  expect(stateless.toOutcome()).toMatchObject({
    verified: false,
    status: null,
    reason: CallbackRejectionReasons.UnsupportedReversal,
  });
});
