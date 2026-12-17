import type { Sisp } from '../../src/application/sisp';
import { signedCallback } from '../pipelines/callback-pipeline-harness';
import { requireKnex } from './knex';

export const sentPair = { entityCode: '00101', referenceNumber: '000012345' };

export const swappedPair = { entityCode: '10112', referenceNumber: '000000345' };

export const serviceReferenceTypes = [
  { transactionCode: '2', messageType: 'P' },
  { transactionCode: '3', messageType: 'M' },
];

export const merchantRef = 'R20260612100000';
export const merchantSession = 'S20260612100000';

export async function serviceTransaction(
  sisp: Sisp,
  transactionCode: string,
  pair: { entityCode?: string; referenceNumber?: string } = sentPair,
) {
  const transaction = await sisp.models.transactions.create({
    merchantRef,
    merchantSession,
    amount: 1500,
    currency: '132',
    transactionCode,
    ...pair,
    payload: { transactionCode, ...pair },
  });

  await sisp.models.transactionAttempts.createFromTransaction(transaction);

  return transaction;
}

export async function legacyServiceTransaction(sisp: Sisp, transactionCode: string) {
  const transaction = await serviceTransaction(sisp, transactionCode);

  await requireKnex(sisp)(sisp.config.tables.transactions)
    .where('id', transaction.id)
    .update({ entity_code: null, reference_number: null });

  return transaction;
}

export function serviceCallback(
  type: { transactionCode: string; messageType: string },
  pair: { entityCode?: string; referenceNumber?: string },
  overrides: Record<string, unknown> = {},
  omittedFields: string[] = [],
) {
  return signedCallback(
    {
      messageType: type.messageType,
      merchantResp: 'C',
      transactionCode: type.transactionCode,
      merchantRespEntityCode: pair.entityCode ?? '',
      merchantRespReferenceNumber: pair.referenceNumber ?? '',
      ...overrides,
    },
    omittedFields,
  );
}

export const recutReceipt = {
  genuine: {
    merchantRespTimeStamp: '2026-06-12 10:00:12',
    merchantRespClientReceipt: 'RECEIPT',
  },
  forged: {
    merchantRespTimeStamp: '2026-06-12 10:00:',
    merchantRespClientReceipt: '12RECEIPT',
  },
};
