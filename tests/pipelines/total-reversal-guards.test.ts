import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import { SettleTotalReversal } from '../../src/application/pipelines/callback/pipes/settle-total-reversal';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { requireKnex } from '../helpers/knex';
import {
  listenToSettlement,
  preparedTotalRefund,
  refundEntriesOf,
  totalReversal,
} from '../helpers/reversal';
import { sideEffectConfig } from '../helpers/side-effect-sisp';

let sisp: Sisp;

afterEach(async () => {
  await sisp.destroy();
});

describe('total reversal guards', () => {
  it.each([
    { posID: '99999' },
    { currency: '840' },
  ])('rejects a reversal whose unsigned %j differs from the prepared request', async (fields) => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
    const prepared = await preparedTotalRefund(sisp);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal(fields));

    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('rejects a reversal for a transaction stored under another POS', async () => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
    const prepared = await preparedTotalRefund(sisp);
    await requireKnex(sisp)(sisp.config.tables.transactions)
      .where('id', prepared.id)
      .update({ pos_id: '99999' });
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal({}, ['posID']));

    expect(outcome.reason).toBe(CallbackRejectionReasons.DetailsMismatch);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('rejects a reversal once the payment left completed', async () => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
    const prepared = await preparedTotalRefund(sisp);
    await sisp.models.transactions.update(prepared.id, { status: 'failed' });
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome.reason).toBe(CallbackRejectionReasons.UnmatchedReversal);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('failed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('rejects a reversal whose prepared entry is already confirmed', async () => {
    sisp = await createSisp(sideEffectConfig(vi.fn()));
    const prepared = await preparedTotalRefund(sisp);
    const [entry] = refundEntriesOf(prepared.payload);
    await sisp.models.transactions.update(prepared.id, {
      payload: {
        ...(prepared.payload as object),
        refunds: [{ ...entry, submissionStatus: 'confirmed' }],
      },
    });
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome.reason).toBe(CallbackRejectionReasons.UnmatchedReversal);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(events.refunded).not.toHaveBeenCalled();
  });

  it('fails closed when a customized pipeline drops SettleTotalReversal', async () => {
    sisp = await createSisp({
      ...sideEffectConfig(vi.fn()),
      pipelines: {
        callback: (defaults) => defaults.filter((pipe) => !(pipe instanceof SettleTotalReversal)),
      },
    });
    const prepared = await preparedTotalRefund(sisp);
    const events = listenToSettlement(sisp);

    const outcome = await sisp.handleCallback(totalReversal());

    expect(outcome.reason).toBe(CallbackRejectionReasons.UnsupportedReversal);
    expect((await sisp.models.transactions.findById(prepared.id))?.status).toBe('completed');
    expect(events.failed).not.toHaveBeenCalled();
    expect(events.refunded).not.toHaveBeenCalled();
  });
});
