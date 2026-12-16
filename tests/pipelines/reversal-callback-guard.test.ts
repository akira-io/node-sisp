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
}));

const credentials = new StaticCredentialsResolver(
  sispCredentials({ posId: 'fixture', posAutCode: 'synthetic', currency: '132' }),
);

it.each([
  { messageType: '10', transactionCode: '4' },
  { messageType: '?' },
  { messageType: '6', transactionCode: '8' },
])('stops authenticated reversal results before payment state handling ($messageType)', async (fields) => {
  const payload = callbackPayloadFrom(fields);
  const next = vi.fn(async () => {});
  const stateful = new CallbackContext(payload);
  const stateless = new StatelessCallbackContext(payload);

  await new ValidateFingerprint(credentials).handle(stateful, next);
  await new VerifyFingerprint(credentials).handle(stateless, next);

  expect(next).not.toHaveBeenCalled();
  expect(stateful.failureReason).toBe(CallbackRejectionReasons.UnsupportedReversal);
  expect(stateful.transactionStatusPropagated).toBe(false);
  expect(stateless.toOutcome()).toMatchObject({
    verified: false,
    status: null,
    reason: CallbackRejectionReasons.UnsupportedReversal,
  });
});
