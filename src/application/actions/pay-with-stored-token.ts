import type { CredentialsResolver } from '../../core/contracts/credentials-resolver';
import type { SispStorage } from '../../core/contracts/storage';
import { TransactionCode } from '../../domain/enums/transaction-code';
import {
  InvalidStoredTokenPaymentError,
  StoredTokenUnavailableError,
} from '../../domain/errors/exceptions';
import type { TransactionRecord } from '../../domain/records';
import type { PaymentRequest } from '../../domain/value-objects/payment-request';
import { paymentRequestDataFrom } from '../../domain/value-objects/payment-request-data';
import type { HttpRequestInfo } from '../../infrastructure/http/request-info';
import {
  parseDecimalAmount,
  validatePaymentInput,
} from '../../infrastructure/http/validate-payment-input';
import { toCents } from '../../support/sisp-amount';
import type { ResolvedSispConfig } from '../config';
import { PaymentContext } from '../pipelines/payment/payment-context';
import type { ProcessPaymentPipeline } from '../pipelines/payment/process-payment-pipeline';
import {
  assertStoredTokenUsable,
  capeVerdeDate,
  type UsableStoredToken,
} from '../tokens/stored-token-policy';
import type { TokenVault } from '../tokens/token-vault';

export type StoredTokenTransactionCode = '6' | '2' | '3';

const STORED_TOKEN_TRANSACTION_CODES: readonly string[] = [
  TransactionCode.TokenPurchase,
  TransactionCode.ServicePayment,
  TransactionCode.PhoneRecharge,
];

export interface StoredTokenPaymentInput {
  tokenId: number;
  ownerReference: string;
  amount: number | string;
  items: readonly Record<string, unknown>[];
  transactionCode?: StoredTokenTransactionCode;
  entityCode?: string;
  referenceNumber?: string;
  currency?: string;
  locale?: string;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  customer_country?: string;
  customer_city?: string;
  customer_address?: string;
  customer_postal_code?: string;
  request?: HttpRequestInfo;
}

export interface StoredTokenPayment {
  transaction: TransactionRecord;
  paymentRequest: PaymentRequest;
}

export class PayWithStoredTokenAction {
  constructor(
    private readonly config: ResolvedSispConfig,
    private readonly credentialsResolver: CredentialsResolver,
    private readonly storage: SispStorage,
    private readonly tokenVault: () => TokenVault,
    private readonly paymentPipeline: () => ProcessPaymentPipeline,
  ) {}

  async handle(input: StoredTokenPaymentInput): Promise<StoredTokenPayment> {
    const vault = this.tokenVault();

    vault.assertCurrentKey();

    const { tokenId, ownerReference, transactionCode, request, ...payment } = input;
    const operation = this.validatedOperation(payment, transactionCode);
    const currency = this.pointOfSaleCurrency(payment.currency);
    const token = await this.lockedUsableToken(tokenId, ownerReference, payment.amount);
    const context = new PaymentContext(
      {
        ...paymentRequestDataFrom(payment),
        currency,
        transactionCode: operation,
        token: vault.open(token.token),
      },
      this.requestInfo(request, payment),
      { tokenId: token.id, captureRequestMetadata: request !== undefined },
    );

    if (request === undefined) {
      context.markPreflightCompleted();
    }

    await this.paymentPipeline().run(context);

    return {
      transaction: context.requireTransaction(),
      paymentRequest: context.requirePaymentRequest(),
    };
  }

  private validatedOperation(payment: Record<string, unknown>, transactionCode: unknown): string {
    const operation = transactionCode ?? TransactionCode.TokenPurchase;

    if (typeof operation !== 'string' || !STORED_TOKEN_TRANSACTION_CODES.includes(operation)) {
      throw new InvalidStoredTokenPaymentError({
        transactionCode: ['A stored token pays with transaction code 6, 2 or 3.'],
      });
    }

    const validation = validatePaymentInput(payment, this.config.paymentValidation, operation);

    if (!validation.valid) {
      throw new InvalidStoredTokenPaymentError(validation.errors);
    }

    return operation;
  }

  private pointOfSaleCurrency(currency: unknown): string {
    const pointOfSale = this.credentialsResolver.resolve().currency;

    if (currency === undefined || currency === null || currency === '') {
      return pointOfSale;
    }

    if (currency !== pointOfSale) {
      throw new InvalidStoredTokenPaymentError({
        currency: ['A stored token pays only in the currency of the point of sale.'],
      });
    }

    return pointOfSale;
  }

  private async lockedUsableToken(
    tokenId: number,
    ownerReference: string,
    amount: number | string,
  ): Promise<UsableStoredToken> {
    if (!Number.isSafeInteger(tokenId) || tokenId < 1) {
      throw new StoredTokenUnavailableError(tokenId);
    }

    const use = {
      tokenId,
      posId: this.credentialsResolver.resolve().posId,
      ownerReference: typeof ownerReference === 'string' ? ownerReference : null,
      amountCents: toCents(parseDecimalAmount(amount) ?? 0),
      today: capeVerdeDate(),
    };

    return this.storage.transaction(async (tx) => {
      const locked = await tx.tokens.lockById(tokenId);

      assertStoredTokenUsable(locked, use, await tx.transactions.tokenUsage(tokenId));

      return locked;
    });
  }

  private requestInfo(
    request: HttpRequestInfo | undefined,
    payment: Record<string, unknown>,
  ): HttpRequestInfo {
    if (request === undefined) {
      return { ip: '', method: '', path: '', headers: {}, query: {}, body: payment };
    }

    const ip = this.config.security.clientIp?.(request) || request.ip;

    return { ...request, ip, body: payment };
  }
}
