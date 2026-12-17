import { expect, it, vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import { CallbackContext } from '../../src/application/pipelines/callback/callback-context';
import { DispatchPaymentEvents } from '../../src/application/pipelines/callback/pipes/dispatch-payment-events';
import { callbackPayloadFrom } from '../../src/domain/value-objects/callback-payload';

it.each([
  'completed',
  'failed',
  'pending',
] as const)('leaves the stored request intact and omits token fields from payment:%s', async (status) => {
  const sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'app-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });
  try {
    const created = await sisp.models.transactions.create({
      merchantRef: 'TEST-REFERENCE',
      merchantSession: 'TEST-SESSION',
      amount: 1500,
    });
    const payload = { request: [{ token: 'fake-test-token', amount: 1500 }] };
    const stored = await sisp.models.transactions.update(created.id, { status, payload });
    const event = vi.fn();
    sisp.on(`payment:${status}`, event);
    const context = new CallbackContext(callbackPayloadFrom({}));
    context.transaction = stored;
    await new DispatchPaymentEvents(sisp.events).handle(context, async () => {});
    expect(event).toHaveBeenCalledExactlyOnceWith({
      transaction: { ...stored, payload: { request: [{ amount: 1500 }] } },
      payload: context.payload,
    });
    expect((await sisp.models.transactions.findById(created.id))?.payload).toEqual(payload);
  } finally {
    await sisp.destroy();
  }
});
