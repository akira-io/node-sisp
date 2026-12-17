import { describe, expect, it } from 'vitest';
import { CallbackContext } from '../../src/application/pipelines/callback/callback-context';
import { MessageType } from '../../src/domain/enums/message-type';
import { TransactionCode } from '../../src/domain/enums/transaction-code';
import {
  PaymentOperationKind,
  transactionPaymentOperation,
} from '../../src/domain/value-objects/payment-operation';
import { signedCallback, useCallbackPipeline } from './callback-pipeline-harness';

const h = useCallbackPipeline();

const tokenPayments = [
  {
    transactionCode: TransactionCode.TokenPurchase,
    kind: PaymentOperationKind.TokenPurchase,
  },
  {
    transactionCode: TransactionCode.ServicePayment,
    kind: PaymentOperationKind.TokenServicePayment,
  },
  {
    transactionCode: TransactionCode.PhoneRecharge,
    kind: PaymentOperationKind.TokenRecharge,
  },
];

describe('token payment callbacks', () => {
  it.each(tokenPayments)('completes messageType B for $kind and keeps the tokenized flag', async ({
    transactionCode,
    kind,
  }) => {
    const merchantRef = `R-B-${transactionCode}`;
    const merchantSession = `S-B-${transactionCode}`;
    const transaction = await h.transactions.create({
      merchantRef,
      merchantSession,
      amount: '1500',
      currency: '132',
      transactionCode,
      tokenized: true,
    });
    await h.attempts.createFromTransaction(transaction);

    const context = await h.pipeline.run(
      new CallbackContext(
        signedCallback({
          messageType: MessageType.TokenPayment,
          merchantResp: '0',
          transactionCode,
          merchantRespMerchantRef: merchantRef,
          merchantRespMerchantSession: merchantSession,
        }),
      ),
    );

    const stored = context.requireTransaction();

    expect(context.failed()).toBe(false);
    expect(stored.status).toBe('completed');
    expect(stored.message_type).toBe(MessageType.TokenPayment);
    expect(stored.tokenized).toBe(true);
    expect(transactionPaymentOperation(stored)).toEqual({
      transactionCode,
      tokenized: true,
      kind,
    });
  });

  it('tells a tokenised service payment from a card service payment that share code 2', async () => {
    const tokenized = await h.transactions.create({
      merchantRef: 'R-CODE-2-TOKEN',
      merchantSession: 'S-CODE-2-TOKEN',
      amount: '1500',
      currency: '132',
      transactionCode: TransactionCode.ServicePayment,
      tokenized: true,
    });
    const card = await h.transactions.create({
      merchantRef: 'R-CODE-2-CARD',
      merchantSession: 'S-CODE-2-CARD',
      amount: '1500',
      currency: '132',
      transactionCode: TransactionCode.ServicePayment,
    });
    await h.attempts.createFromTransaction(tokenized);
    await h.attempts.createFromTransaction(card);

    const tokenizedCallback = await h.pipeline.run(
      new CallbackContext(
        signedCallback({
          messageType: MessageType.TokenPayment,
          merchantResp: '0',
          transactionCode: TransactionCode.ServicePayment,
          merchantRespMerchantRef: tokenized.merchant_ref,
          merchantRespMerchantSession: tokenized.merchant_session,
        }),
      ),
    );
    const cardCallback = await h.pipeline.run(
      new CallbackContext(
        signedCallback({
          messageType: MessageType.TokenPayment,
          merchantResp: '0',
          transactionCode: TransactionCode.ServicePayment,
          merchantRespMerchantRef: card.merchant_ref,
          merchantRespMerchantSession: card.merchant_session,
        }),
      ),
    );

    const tokenizedOperation = transactionPaymentOperation(tokenizedCallback.requireTransaction());
    const cardOperation = transactionPaymentOperation(cardCallback.requireTransaction());

    expect(tokenizedCallback.failed()).toBe(false);
    expect(cardCallback.failed()).toBe(false);
    expect(tokenizedCallback.requireTransaction().message_type).toBe(MessageType.TokenPayment);
    expect(cardCallback.requireTransaction().message_type).toBe(MessageType.TokenPayment);
    expect(tokenizedCallback.requireTransaction().transaction_code).toBe(card.transaction_code);
    expect(tokenizedOperation?.kind).toBe(PaymentOperationKind.TokenServicePayment);
    expect(cardOperation?.kind).toBe(PaymentOperationKind.ServicePayment);
    expect(tokenizedOperation).not.toEqual(cardOperation);
  });
});
