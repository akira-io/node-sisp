import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSisp } from '../../src/application/create-sisp';
import type { Sisp } from '../../src/application/sisp';
import {
  callbackPayloadFrom,
  callbackPayloadToFormFields,
} from '../../src/domain/value-objects/callback-payload';
import { generateCallbackFingerprint } from '../../src/infrastructure/fingerprints/callback-fingerprint';
import { computeToken } from '../../src/infrastructure/fingerprints/token';
import { sispRoutes } from '../../src/presentation/express';
import { extractForm } from '../helpers/auto-submit-form';
import { requireKnex } from '../helpers/knex';

const POS_AUT_CODE = 'TEST_POS_AUT_CODE';

const INVALID_SERVICE_REFERENCE_BODY = {
  message: 'The given data was invalid.',
  errors: {
    entityCode: ['The entityCode must be exactly 5 digits.'],
    referenceNumber: ['The referenceNumber must be exactly 9 digits.'],
  },
};

const serviceBody = {
  amount: '1500',
  entityCode: '10010',
  referenceNumber: '123456789',
  'items[0][product_name]': 'Factura',
  'items[0][quantity]': '1',
  'items[0][unit_price]': '1500',
  'items[0][total_price]': '1500',
};

function signedServiceCallback(fields: Record<string, string>): Record<string, string | number> {
  const post = {
    messageType: 'P',
    merchantResp: 'C',
    merchantRespCP: '01',
    merchantRespTid: 'TID-SERVICE',
    merchantRespMerchantRef: fields.merchantRef,
    merchantRespMerchantSession: fields.merchantSession,
    merchantRespPurchaseAmount: fields.amount,
    merchantRespMessageID: 'MSG-SERVICE',
    merchantRespPan: '****-****-****-1234',
    merchantRespTimeStamp: '2026-06-12 10:00:05',
    merchantRespReferenceNumber: fields.referenceNumber,
    merchantRespEntityCode: fields.entityCode,
    merchantRespClientReceipt: 'RECEIPT-SERVICE',
    merchantRespAdditionalErrorMessage: '',
    merchantRespReloadCode: '',
    posID: fields.posID,
    currency: fields.currency,
    transactionCode: fields.transactionCode,
  };
  const fingerprint = generateCallbackFingerprint(
    computeToken(POS_AUT_CODE),
    callbackPayloadFrom(post),
  );

  return callbackPayloadToFormFields(
    callbackPayloadFrom({ ...post, resultFingerPrint: fingerprint }),
  );
}

describe('service payment', () => {
  let sisp: Sisp;
  let app: express.Express;

  beforeEach(async () => {
    sisp = await createSisp({
      posId: '90051',
      posAutCode: POS_AUT_CODE,
      sandbox: true,
      appKey: 'app-key',
      transactionCode: '2',
      database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    });
    app = express();
    app.use('/sisp', sispRoutes(sisp));
  });

  afterEach(async () => {
    await sisp.destroy();
  });

  it('rejects a service payment whose entity or reference has the wrong length or shape', async () => {
    const shortEntity = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send({ ...serviceBody, entityCode: '1001' })
      .expect(422);
    const longReference = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send({ ...serviceBody, referenceNumber: '1234567890' })
      .expect(422);
    const letters = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send({ ...serviceBody, entityCode: '1001A', referenceNumber: '12345678B' })
      .expect(422);

    expect(shortEntity.body.errors.entityCode).toEqual([
      'The entityCode must be exactly 5 digits.',
    ]);
    expect(longReference.body.errors.referenceNumber).toEqual([
      'The referenceNumber must be exactly 9 digits.',
    ]);
    expect(letters.body).toEqual(INVALID_SERVICE_REFERENCE_BODY);
  });

  it('stores the request reference and completes on a messageType P callback', async () => {
    const payment = await request(app)
      .post('/sisp/payment')
      .type('form')
      .send(serviceBody)
      .expect(200);
    const form = extractForm(payment.text);

    expect(form.fields.transactionCode).toBe('2');
    expect(form.fields.entityCode).toBe('10010');
    expect(form.fields.referenceNumber).toBe('123456789');

    const callback = await request(app)
      .post('/sisp/callback')
      .type('form')
      .send(signedServiceCallback(form.fields))
      .expect(302);
    const location = callback.headers.location as string;
    const result = await request(app).get(location).expect(200);
    const stored = await sisp.models.transactions.findByRef(form.fields.merchantRef ?? '');

    expect(result.body.transaction.status).toBe('completed');
    expect(result.body.transaction.message_type).toBe('P');
    expect(result.body.transaction.entity_code).toBe('10010');
    expect(result.body.transaction.reference_number).toBe('123456789');
    expect(result.body.error).toBeNull();
    expect(stored?.entity_code).toBe('10010');
    expect(stored?.reference_number).toBe('123456789');
    expect(stored?.message_type).toBe('P');
    expect(stored?.merchant_response).toBe('C');
  });

  it('posts the configured service code when the client sends a blank one', async () => {
    const clientCoded = await createSisp({
      posId: '90051',
      posAutCode: POS_AUT_CODE,
      sandbox: true,
      appKey: 'app-key',
      transactionCode: '2',
      paymentValidation: { allowClientTransactionCode: true },
      database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    });
    const clientApp = express();
    clientApp.use('/sisp', sispRoutes(clientCoded));

    try {
      const payment = await request(clientApp)
        .post('/sisp/payment')
        .type('form')
        .send({ ...serviceBody, transactionCode: '' })
        .expect(200);

      expect(extractForm(payment.text).fields.transactionCode).toBe('2');
    } finally {
      await clientCoded.destroy();
    }
  });

  it.each([
    '/sisp/payment',
    '/sisp/payment/intent',
  ])('answers the payment route contract when a checkout replayed on %s cannot recover its service reference', async (route) => {
    const checkout = { ...serviceBody, idempotency_key: 'legacy-service-intent' };

    await request(app).post(route).type('form').send(checkout).expect(200);

    const [created] = await requireKnex(sisp)(sisp.config.tables.transactions);
    await requireKnex(sisp)(sisp.config.tables.transactions)
      .where('id', created.id)
      .update({ entity_code: null, reference_number: null });
    await sisp.models.transactions.update(Number(created.id), {
      payload: {},
      status: 'failed',
      transaction_id: 'TID-FAILED',
      message_type: '13',
    });

    const replay = await request(app).post(route).type('form').send(checkout).expect(422);

    expect(replay.body).toEqual(INVALID_SERVICE_REFERENCE_BODY);
  });

  it('keeps a purchase when the entity or reference is longer than the column', async () => {
    const purchase = await createSisp({
      posId: '90051',
      posAutCode: POS_AUT_CODE,
      sandbox: true,
      appKey: 'app-key',
      database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    });
    const purchaseApp = express();
    purchaseApp.use('/sisp', sispRoutes(purchase));

    try {
      const payment = await request(purchaseApp)
        .post('/sisp/payment')
        .type('form')
        .send({ ...serviceBody, entityCode: '123456', referenceNumber: '1234567890' })
        .expect(200);
      const stored = await purchase.models.transactions.findByRef(
        extractForm(payment.text).fields.merchantRef ?? '',
      );

      expect(stored?.entity_code).toBeNull();
      expect(stored?.reference_number).toBeNull();
    } finally {
      await purchase.destroy();
    }
  });
});
