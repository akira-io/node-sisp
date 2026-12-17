import { toThousandths } from '../../support/sisp-amount';
import { sha512Base64 } from './hash';
import { javaLong } from './java-long';

export interface PaymentFingerprintData {
  amount: number | string;
  timeStamp?: string;
  merchantRef?: string;
  merchantSession?: string;
  posID?: string;
  currency?: string;
  transactionCode?: string;
  entityCode?: string;
  referenceNumber?: string;
  token?: string;
}

export function generatePaymentFingerprint(token: string, data: PaymentFingerprintData): string {
  const content =
    token +
    (data.timeStamp ?? '') +
    String(toThousandths(data.amount)) +
    (data.merchantRef ?? '') +
    (data.merchantSession ?? '') +
    (data.posID ?? '') +
    (data.currency ?? '') +
    (data.transactionCode ?? '') +
    withoutLeadingZeros(data.entityCode) +
    withoutLeadingZeros(data.referenceNumber) +
    (data.token?.trim() ?? '');

  return sha512Base64(content);
}

function withoutLeadingZeros(value: string | undefined): string {
  const trimmed = value?.trim() ?? '';

  return /^\d+$/.test(trimmed) ? javaLong(trimmed) : trimmed;
}
