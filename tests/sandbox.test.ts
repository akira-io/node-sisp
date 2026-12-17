import { describe, expect, it } from 'vitest';
import { credentialsFromConfig, resolveConfig, type SispConfig } from '../src/application/config';
import { BuildSandboxPayloadAction } from '../src/application/sandbox';
import { StaticCredentialsResolver } from '../src/core/contracts/credentials-resolver';
import { callbackPayloadToFormFields } from '../src/domain/value-objects/callback-payload';
import { validateCallbackFingerprint } from '../src/infrastructure/fingerprints/callback-fingerprint';
import { computeToken } from '../src/infrastructure/fingerprints/token';
import { renderAutoSubmitForm } from '../src/infrastructure/http/auto-submit-form';

function actionFor(overrides: Partial<SispConfig> = {}) {
  const config = resolveConfig({
    posId: '90051',
    posAutCode: 'TEST_POS_AUT_CODE',
    sandbox: true,
    database: { client: 'better-sqlite3', connection: { filename: ':memory:' } },
    ...overrides,
  });

  return new BuildSandboxPayloadAction(
    config,
    new StaticCredentialsResolver(credentialsFromConfig(config)),
  );
}

describe('BuildSandboxPayloadAction', () => {
  it('builds a correctly signed success callback payload', () => {
    const payload = actionFor().handle({ amount: 1500, merchantRef: 'R1', merchantSession: 'S1' });

    expect(payload.messageType).toBe('8');
    expect(payload.merchantRef).toBe('R1');
    expect(payload.posID).toBe('90051');
    expect(payload.currency).toBe('132');
    expect(validateCallbackFingerprint(computeToken('TEST_POS_AUT_CODE'), payload)).toBe(true);
  });

  it('builds signed decline and service payment callbacks on demand', () => {
    const failed = actionFor().handle({ amount: 100 }, 'failed');
    const servicePayment = actionFor().handle({ amount: 100 }, 'service-payment');

    expect(failed.messageType).toBe('6');
    expect(failed.errorCode).toBe('F');
    expect(failed.errorDescription).toBe('FALHA NA AUTENTICACAO CLIENTE');
    expect(failed.additionalErrorMessage).toBe('FALHA NA AUTENTICACAO CLIENTE');
    expect(failed.amountProvided).toBe(false);
    expect(servicePayment.messageType).toBe('P');
    expect(validateCallbackFingerprint(computeToken('TEST_POS_AUT_CODE'), failed)).toBe(true);
    expect(validateCallbackFingerprint(computeToken('TEST_POS_AUT_CODE'), servicePayment)).toBe(
      true,
    );
  });

  it.each(['', '   '])('signs a blank currency %j as the point of sale currency', (currency) => {
    const payload = actionFor({ currency: '978' }).handle({ amount: 1500, currency });

    expect(payload.currency).toBe('978');
    expect(validateCallbackFingerprint(computeToken('TEST_POS_AUT_CODE'), payload)).toBe(true);
  });

  it('fills refs and timestamps from the generators when omitted', () => {
    const payload = actionFor().handle({ amount: 100 });

    expect(payload.merchantRef).toMatch(/^R[0-9a-z]{14}$/);
    expect(payload.merchantSession).toMatch(/^S[0-9a-z]{14}$/);
    expect(payload.timeStamp).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(payload.transactionID).toMatch(/^FAKE/);
  });

  it('refuses to build payloads outside sandbox mode', () => {
    expect(() => actionFor({ sandbox: false }).handle({ amount: 100 })).toThrow(
      'Sandbox payloads can only be generated when SISP sandbox mode is enabled.',
    );
  });
});

describe('renderAutoSubmitForm', () => {
  it('renders an auto-submitting form with hidden callback fields', () => {
    const payload = actionFor().handle({ amount: 1500, merchantRef: 'R1', merchantSession: 'S1' });
    const html = renderAutoSubmitForm(
      'http://localhost:3000/sisp/callback',
      callbackPayloadToFormFields(payload),
      'SISP Sandbox - Processing',
    );

    expect(html).toContain("body onload='document.forms[0].submit()'");
    expect(html).toContain("form action='http://localhost:3000/sisp/callback' method='post'");
    expect(html).toContain("name='merchantRespMerchantRef' value='R1'");
    expect(html).toContain("name='resultFingerPrint'");
  });

  it('escapes HTML in field values', () => {
    const html = renderAutoSubmitForm('/cb', { note: `<script>'x'</script>` }, 't');

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;&#039;x&#039;&lt;/script&gt;');
  });
});
