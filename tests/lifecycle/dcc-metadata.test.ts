import { describe, expect, it, vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import {
  callbackPayloadFrom,
  callbackPayloadToFormFields,
} from '../../src/domain/value-objects/callback-payload';

const selected = {
  dcc: 'Y',
  dccAmount: '12.50',
  dccCurrency: 'EUR',
  dccMarkup: '2.40',
  dccRate: '110.265',
};

describe('optional DCC callback metadata', () => {
  it('round trips complete metadata without converting its decimal strings', () => {
    const payload = callbackPayloadFrom(selected);

    expect(payload.dcc).toEqual({
      verified: false,
      status: 'selected',
      amount: '12.50',
      currency: 'EUR',
      markup: '2.40',
      rate: '110.265',
    });
    expect(callbackPayloadToFormFields(payload)).toMatchObject(selected);
  });

  it('distinguishes absence, explicit non-selection and an incomplete response', () => {
    expect(callbackPayloadFrom({}).dcc).toBeUndefined();
    expect(callbackPayloadFrom({ dcc: 'N' }).dcc).toEqual({
      verified: false,
      status: 'not-selected',
    });
    expect(callbackPayloadFrom({ ...selected, dccRate: undefined }).dcc).toEqual({
      verified: false,
      status: 'incomplete',
    });
  });

  it('retains metadata separately from the confirmed purchase amount and status', async () => {
    const sisp = await createSisp({
      posId: '90051',
      posAutCode: 'TEST_POS_AUT_CODE',
      sandbox: true,
      appKey: 'app-key',
      database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    });

    try {
      const transaction = await sisp.models.transactions.create({
        merchantRef: 'R20260612100000',
        merchantSession: 'S20260612100000',
        amount: 1500,
      });
      const completed = vi.fn();
      sisp.on('payment:completed', completed);
      const callback = sisp.generateSandboxPayload({
        amount: transaction.amount,
        merchantRef: transaction.merchant_ref,
        merchantSession: transaction.merchant_session,
      });
      const payload = callbackPayloadFrom({
        ...callbackPayloadToFormFields(callback),
        ...selected,
      });

      const outcome = await sisp.handleCallback(payload);
      const saved = await sisp.models.transactions.findById(transaction.id);

      expect(outcome.verified).toBe(true);
      expect(outcome.transaction.status).toBe('completed');
      expect(outcome.payload.dcc).toEqual(payload.dcc);
      expect(saved).toMatchObject({
        amount: transaction.amount,
        status: 'completed',
        payload: { unverified_dcc: payload.dcc },
      });
      expect(completed).toHaveBeenCalledExactlyOnceWith({
        transaction: expect.objectContaining({ id: transaction.id }),
        payload: expect.objectContaining({ dcc: payload.dcc }),
      });
    } finally {
      await sisp.destroy();
    }
  });
});
