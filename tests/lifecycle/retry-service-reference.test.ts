import express from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import { sispRoutes } from '../../src/presentation/express';
import { request } from '../helpers/request';

const INVALID_SERVICE_REFERENCE_BODY = {
  message: 'The given data was invalid.',
  errors: {
    entityCode: ['The entityCode must be exactly 5 digits.'],
    referenceNumber: ['The referenceNumber must be exactly 9 digits.'],
  },
};

let sisp: Sisp;
let app: express.Express;

beforeEach(async () => {
  sisp = await createSisp({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    appKey: 'app-key',
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
  });

  app = express();
  app.use('/sisp', sispRoutes(sisp));
});

afterEach(async () => {
  await sisp.destroy();
});

describe('retry a service payment', () => {
  it('sends the stored service reference on the retried form', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-SERVICE',
      merchantSession: 'S-SERVICE',
      amount: 1500,
      transactionCode: '2',
      entityCode: '10010',
      referenceNumber: '123456789',
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);

    expect(response.text).toContain("name='entityCode' value='10010'");
    expect(response.text).toContain("name='referenceNumber' value='123456789'");
  });

  it('names only the field that cannot be recovered', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-HALF',
      merchantSession: 'S-HALF',
      amount: 1500,
      transactionCode: '2',
      payload: { entityCode: '01001', referenceNumber: '12345' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(422);

    expect(response.body.errors).toEqual({
      referenceNumber: ['The referenceNumber must be exactly 9 digits.'],
    });
  });

  it('recovers the service reference from the stored request of a row created before migration 0009', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-LEGACY',
      merchantSession: 'S-LEGACY',
      amount: 1500,
      transactionCode: '2',
      payload: { entityCode: '01001', referenceNumber: '000000123' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    expect(transaction.entity_code).toBeNull();

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);

    expect(response.text).toContain("name='entityCode' value='01001'");
    expect(response.text).toContain("name='referenceNumber' value='000000123'");
  });

  it('writes the recovered service reference back to the transaction on POST', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-LEGACY-WRITE',
      merchantSession: 'S-LEGACY-WRITE',
      amount: 1500,
      transactionCode: '2',
      payload: { entityCode: '01001', referenceNumber: '000000123' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);
    const retried = await sisp.models.transactions.findById(transaction.id);

    expect(retried?.entity_code).toBe('01001');
    expect(retried?.reference_number).toBe('000000123');
  });

  it('refuses to retry a service payment whose reference cannot be recovered', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-LOST',
      merchantSession: 'S-LOST',
      amount: 1500,
      transactionCode: '2',
      payload: { entityCode: '', referenceNumber: '' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(422);
    const untouched = await sisp.models.transactions.findById(transaction.id);
    const attempts = await sisp.models.transactionAttempts.listByTransaction(transaction.id);

    expect(response.body).toEqual(INVALID_SERVICE_REFERENCE_BODY);
    expect(untouched?.status).toBe('failed');
    expect(attempts.filter((attempt) => attempt.attempt_number > 1)).toHaveLength(0);
  });

  it('prefers the stored columns over the stored request payload', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-BOTH',
      merchantSession: 'S-BOTH',
      amount: 1500,
      transactionCode: '2',
      entityCode: '10010',
      referenceNumber: '123456789',
      payload: { entityCode: '99999', referenceNumber: '999999999' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).post(sisp.signedRetryUrl(transaction.id)).expect(200);
    const retried = await sisp.models.transactions.findById(transaction.id);

    expect(response.text).toContain("name='entityCode' value='10010'");
    expect(response.text).toContain("name='referenceNumber' value='123456789'");
    expect(retried?.entity_code).toBe('10010');
    expect(retried?.reference_number).toBe('123456789');
  });

  it('answers 422 on the GET retry form when the service reference cannot be recovered', async () => {
    const created = await sisp.models.transactions.create({
      merchantRef: 'R-LOST-GET',
      merchantSession: 'S-LOST-GET',
      amount: 1500,
      transactionCode: '2',
      payload: { entityCode: '1234', referenceNumber: '' },
    });
    const transaction = await sisp.models.transactions.update(created.id, {
      status: 'failed',
      transaction_id: 'TID-1',
      message_type: '6',
    });

    const response = await request(app).get(sisp.signedRetryUrl(transaction.id)).expect(422);

    expect(response.body).toEqual(INVALID_SERVICE_REFERENCE_BODY);
  });
});
