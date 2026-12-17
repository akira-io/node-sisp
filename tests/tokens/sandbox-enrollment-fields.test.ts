import { describe, expect, it } from 'vitest';
import { TAMPERED_FINGERPRINT } from '../../src/application/sandbox';
import { sandboxEnrollmentFields } from '../../src/application/sandbox-token-enrollment';
import { MerchantResponse } from '../../src/domain/enums/merchant-response';

describe('sandboxEnrollmentFields', () => {
  const fields = sandboxEnrollmentFields(
    { merchantRef: 'R1', merchantSession: 'S1', timeStamp: '2026-12-17 10:00:05' },
    'secret',
  );

  it('approves with the token approval merchant response', () => {
    expect(fields.merchantResp).toBe(MerchantResponse.TokenApproved);
  });

  it('issues a nine digit token, a numeric message id and transaction id', () => {
    expect(fields.token).toMatch(/^\d{9}$/);
    expect(fields.merchantRespMessageID).toMatch(/^MSG\d{8}$/);
    expect(fields.merchantRespTid).toMatch(/^\d{7}$/);
  });

  it('signs with a fingerprint other than the tampered marker', () => {
    expect(fields.resultFingerPrint).not.toBe(TAMPERED_FINGERPRINT);
  });
});
