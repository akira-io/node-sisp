import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { sha512Base64 } from '../../src/infrastructure/fingerprints/hash';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import { sispRoutes } from '../../src/presentation/express';
import { extractForm } from '../helpers/auto-submit-form';
import { requireKnex } from '../helpers/knex';

const POS_AUT_CODE = 'TEST_POS_AUT_CODE';

const rechargeItems = {
  amount: '1500',
  'items[0][product_name]': 'Recarga',
  'items[0][quantity]': '1',
  'items[0][unit_price]': '1500',
  'items[0][total_price]': '1500',
};

const rechargeBody = { ...rechargeItems, entityCode: '00003' };

function rechargePreHash(fields: Record<string, string>, phone: string): string {
  return (
    computeToken(POS_AUT_CODE) +
    fields.timeStamp +
    '1500000' +
    fields.merchantRef +
    fields.merchantSession +
    '90051' +
    '132' +
    '3' +
    '3' +
    phone
  );
}

describe('phone recharge reference', () => {
  let sisp: Sisp;
  let app: express.Express;

  beforeEach(async () => {
    sisp = await createSisp({
      posId: '90051',
      posAutCode: POS_AUT_CODE,
      sandbox: true,
      appKey: 'app-key',
      transactionCode: '3',
      database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    });
    app = express();
    app.use('/sisp', sispRoutes(sisp));
  });

  afterEach(async () => {
    await sisp.destroy();
  });

  async function failedRecharge(phone: string): Promise<number> {
    const payment = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send({ ...rechargeBody, referenceNumber: phone })
      .expect(200);
    const stored = await sisp.models.transactions.findByRef(
      extractForm(payment.text).fields.merchantRef ?? '',
    );
    const failed = await sisp.models.transactions.update(Number(stored?.id), {
      status: 'failed',
      transaction_id: 'TID-RECHARGE',
      message_type: '6',
    });

    return failed.id;
  }

  it.each([
    '9912345',
    '991234567',
  ])('sends, signs and stores the phone number %s of a recharge', async (phone) => {
    const payment = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send({ ...rechargeBody, referenceNumber: phone })
      .expect(200);
    const { fields } = extractForm(payment.text);
    const stored = await sisp.models.transactions.findByRef(fields.merchantRef ?? '');

    expect(fields.transactionCode).toBe('3');
    expect(fields.entityCode).toBe('00003');
    expect(fields.referenceNumber).toBe(phone);
    expect(fields.fingerprint).toBe(sha512Base64(rechargePreHash(fields, phone)));
    expect(stored?.entity_code).toBe('00003');
    expect(stored?.reference_number).toBe(phone);
  });

  it.each([
    '9912345',
    '991234567',
  ])('retries a recharge with the phone number %s it was created with', async (phone) => {
    const id = await failedRecharge(phone);

    const retry = await request(app).post(sisp.signedRetryUrl(id)).expect(200);
    const { fields } = extractForm(retry.text);
    const retried = await sisp.models.transactions.findById(id);

    expect(fields.transactionCode).toBe('3');
    expect(fields.entityCode).toBe('00003');
    expect(fields.referenceNumber).toBe(phone);
    expect(fields.fingerprint).toBe(sha512Base64(rechargePreHash(fields, phone)));
    expect(retried?.entity_code).toBe('00003');
    expect(retried?.reference_number).toBe(phone);
  });

  it('recovers the phone number from the stored request of a recharge saved without it', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-RECHARGE',
      merchantSession: 'S-RECHARGE',
      amount: 1500,
      transactionCode: '3',
      payload: { entityCode: '00003', referenceNumber: '9912345' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    expect(transaction.reference_number).toBeNull();

    const retry = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);
    const { fields } = extractForm(retry.text);
    const retried = await sisp.models.transactions.findById(transaction.id);

    expect(fields.entityCode).toBe('00003');
    expect(fields.referenceNumber).toBe('9912345');
    expect(fields.fingerprint).toBe(sha512Base64(rechargePreHash(fields, '9912345')));
    expect(retried?.reference_number).toBe('9912345');
  });

  it('rejects a recharge whose entity or phone number is longer than the protocol field or not digits', async () => {
    const longPhone = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send({ ...rechargeBody, referenceNumber: '9912345678' })
      .expect(422);
    const letters = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send({ ...rechargeBody, entityCode: '0003A', referenceNumber: '+2389912345' })
      .expect(422);
    const longEntity = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send({ ...rechargeBody, entityCode: '000003', referenceNumber: '9912345' })
      .expect(422);

    expect(longPhone.body.errors).toEqual({
      referenceNumber: ['The referenceNumber must be at most 9 digits.'],
    });
    expect(letters.body.errors).toEqual({
      entityCode: ['The entityCode must be at most 5 digits.'],
      referenceNumber: ['The referenceNumber must be at most 9 digits.'],
    });
    expect(longEntity.body.errors).toEqual({
      entityCode: ['The entityCode must be at most 5 digits.'],
    });
  });

  it('still accepts a recharge that sends neither field', async () => {
    const payment = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send(rechargeItems)
      .expect(200);
    const { fields } = extractForm(payment.text);
    const stored = await sisp.models.transactions.findByRef(fields.merchantRef ?? '');

    expect(fields.referenceNumber).toBe('');
    expect(stored?.reference_number).toBeNull();
  });

  it('sends, signs and stores a phone number given as a JSON number', async () => {
    const payment = await request(app)
      .post('/sisp/payment')
      .send({
        amount: 1500,
        entityCode: 3,
        referenceNumber: 9912345,
        items: [{ product_name: 'Recarga', quantity: 1, unit_price: 1500, total_price: 1500 }],
      })
      .expect(200);
    const { fields } = extractForm(payment.text);
    const stored = await sisp.models.transactions.findByRef(fields.merchantRef ?? '');

    expect(fields.entityCode).toBe('3');
    expect(fields.referenceNumber).toBe('9912345');
    expect(fields.fingerprint).toBe(sha512Base64(rechargePreHash(fields, '9912345')));
    expect(stored?.reference_number).toBe('9912345');
  });

  it('refuses to retry a recharge whose stored phone number breaks the protocol field', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-RECHARGE-LONG',
      merchantSession: 'S-RECHARGE-LONG',
      amount: 1500,
      transactionCode: '3',
      payload: { entityCode: '00003', referenceNumber: '9912345678' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(422);
    const attempts = await sisp.models.transactionAttempts.listByTransaction(transaction.id);

    expect(response.body).toEqual({
      message: 'The given data was invalid.',
      errors: { referenceNumber: ['The referenceNumber must be at most 9 digits.'] },
    });
    expect(attempts.filter((attempt) => attempt.attempt_number > 1)).toHaveLength(0);
  });

  it('recovers the phone number of a row without a transaction code under the configured recharge code', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-RECHARGE-UNCODED',
      merchantSession: 'S-RECHARGE-UNCODED',
      amount: 1500,
      payload: { entityCode: '00003', referenceNumber: '9912345' },
    });
    await requireKnex(sisp)(sisp.config.tables.transactions)
      .where('id', created.id)
      .update({ transaction_code: null });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    expect(transaction.transaction_code).toBeNull();

    const retry = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);
    const { fields } = extractForm(retry.text);

    expect(fields.transactionCode).toBe('3');
    expect(fields.referenceNumber).toBe('9912345');
    expect(fields.fingerprint).toBe(sha512Base64(rechargePreHash(fields, '9912345')));
  });
});
