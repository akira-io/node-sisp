import { describe, expect, it } from 'vitest';
import { createStatelessSisp } from '../../src/application/create-stateless-sisp';
import { CorrelationRequiredError } from '../../src/domain/errors/exceptions';
import { callbackPayloadToFormFields } from '../../src/domain/value-objects/callback-payload';
import { extractForm } from '../helpers/auto-submit-form';
import { build, items, request } from './handlers-harness';
import { InMemoryPaymentCorrelationStore } from './in-memory-correlation-store';

describe('StatelessSispHttpHandlers', () => {
  it('rejects invalid payment input with 422', async () => {
    const { handlers } = build(new InMemoryPaymentCorrelationStore());

    const result = await handlers.handlePayment(request({ body: { amount: '0' } }));

    expect(result.type).toBe('json');

    if (result.type === 'json') {
      expect(result.status).toBe(422);
    }
  });

  it('records the payment and renders the auto-submit form', async () => {
    const correlation = new InMemoryPaymentCorrelationStore();
    const { handlers } = build(correlation);

    const result = await handlers.handlePayment(request({ body: { amount: '1500', items } }));

    expect(result.type).toBe('html');
    expect(correlation.recorded).toHaveLength(1);

    const form = extractForm(result.type === 'html' ? result.html : '');

    expect(form.fields.merchantRef).toBe(correlation.recorded[0]?.merchantRef);
  });

  it('signs and records a blank currency as the point of sale currency', async () => {
    const correlation = new InMemoryPaymentCorrelationStore();
    const { handlers } = build(correlation);

    const result = await handlers.handlePayment(
      request({ body: { amount: '1500', currency: '', items } }),
    );
    const form = extractForm(result.type === 'html' ? result.html : '');

    expect(form.fields.currency).toBe('132');
    expect(correlation.recorded[0]?.currency).toBe('132');
  });

  it('throws CorrelationRequiredError when handlePayment runs without a store', async () => {
    const { handlers } = build(null);

    await expect(
      handlers.handlePayment(request({ body: { amount: '1500' } })),
    ).rejects.toBeInstanceOf(CorrelationRequiredError);
  });

  it('returns the gateway action and fields as JSON from the intent handler', async () => {
    const correlation = new InMemoryPaymentCorrelationStore();
    const { handlers } = build(correlation);

    const result = await handlers.handlePaymentIntent(request({ body: { amount: '1500', items } }));

    expect(result.type).toBe('json');
    expect(correlation.recorded).toHaveLength(1);

    const data = result.type === 'json' ? (result.data as Record<string, unknown>) : {};

    expect(typeof data.action).toBe('string');
    expect(data.ref).toBe(correlation.recorded[0]?.merchantRef);
  });

  it('redirects a POST callback to a signed result url', async () => {
    const correlation = new InMemoryPaymentCorrelationStore();
    const { handlers } = build(correlation);

    const payment = await handlers.handlePayment(request({ body: { amount: '1500', items } }));
    const form = extractForm(payment.type === 'html' ? payment.html : '');
    const sandbox = await handlers.handleSandbox(
      request({
        method: 'GET',
        query: {
          amount: '1500',
          merchantRef: form.fields.merchantRef,
          merchantSession: form.fields.merchantSession,
          status: 'success',
        },
      }),
    );
    const callbackForm = extractForm(sandbox.type === 'html' ? sandbox.html : '');

    const result = await handlers.handleCallback(
      request({ method: 'POST', path: '/sisp/callback', body: callbackForm.fields }),
    );

    expect(result.type).toBe('redirect');
    expect(result.type === 'redirect' ? result.location : '').toContain('signature=');
    expect(result.type === 'redirect' ? result.location : '').toContain('verified=1');
  });

  it('builds the POST callback payload from the body alone, ignoring the query string, matching the stateful handler', async () => {
    const correlation = new InMemoryPaymentCorrelationStore();
    const { handlers } = build(correlation);

    const payment = await handlers.handlePayment(request({ body: { amount: '1500', items } }));
    const form = extractForm(payment.type === 'html' ? payment.html : '');
    const sandbox = await handlers.handleSandbox(
      request({
        method: 'GET',
        query: {
          amount: '1500',
          merchantRef: form.fields.merchantRef,
          merchantSession: form.fields.merchantSession,
          status: 'success',
        },
      }),
    );
    const callbackForm = extractForm(sandbox.type === 'html' ? sandbox.html : '');
    const { posID: _posID, ...bodyWithoutPosID } = callbackForm.fields;

    const result = await handlers.handleCallback(
      request({
        method: 'POST',
        path: '/sisp/callback',
        query: { posID: 'attacker-supplied-posid' },
        body: bodyWithoutPosID,
      }),
    );

    expect(result.type).toBe('redirect');
    expect(result.type === 'redirect' ? result.location : '').toContain('verified=1');
  });

  it('returns JSON from a POST callback when no appKey is configured', async () => {
    const { handlers } = build(null, null);

    const result = await handlers.handleCallback(
      request({ method: 'POST', path: '/sisp/callback', body: { resultFingerPrint: 'forged' } }),
    );

    expect(result.type).toBe('json');

    const data = result.type === 'json' ? (result.data as Record<string, unknown>) : {};

    expect(data.verified).toBe(false);
    expect(data.status).toBeNull();
  });

  it('signs a rejected callback result without a status a consumer could switch on', async () => {
    const correlation = new InMemoryPaymentCorrelationStore();
    const { handlers } = build(correlation);

    await handlers.handlePayment(request({ body: { amount: '1500', items } }));

    const recorded = correlation.recorded[0];
    const result = await handlers.handleCallback(
      request({
        method: 'POST',
        path: '/sisp/callback',
        body: {
          merchantRespMerchantRef: recorded?.merchantRef,
          merchantRespMerchantSession: recorded?.merchantSession,
          merchantRespPurchaseAmount: '1500',
          messageType: '8',
          resultFingerPrint: 'forged',
        },
      }),
    );

    const location = result.type === 'redirect' ? result.location : '';

    expect(location).toContain('verified=0');
    expect(location).toContain('reason=invalid_callback_fingerprint');
    expect(location).not.toContain('status=');
  });

  it('serves the country list', () => {
    const { handlers } = build(null);

    const result = handlers.handleCountries();

    expect(result.type).toBe('json');

    const data = result.type === 'json' ? (result.data as Record<string, unknown>) : {};

    expect(Object.keys(data).length).toBeGreaterThan(0);
  });

  it('404s the sandbox handler outside sandbox mode', async () => {
    const { handlers } = build(null, null, false);

    const result = await handlers.handleSandbox(request({ method: 'GET' }));

    expect(result.type).toBe('json');

    if (result.type === 'json') {
      expect(result.status).toBe(404);
    }
  });
});

describe('StatelessSispHttpHandlers without a correlation store', () => {
  function statelessSisp(expectedPayment?: () => Promise<{ amount: number }>) {
    return createStatelessSisp({
      posId: '90000045',
      posAutCode: 'code',
      sandbox: true,
      baseUrl: 'https://shop.test',
      appKey: 'app-key',
      ...(expectedPayment ? { expectedPayment } : {}),
    });
  }

  function completedCallbackBody(sisp: ReturnType<typeof statelessSisp>) {
    const built = sisp.payment().amount(1500).build();

    return callbackPayloadToFormFields(
      sisp.generateSandboxPayload({
        amount: 1500,
        merchantRef: built.merchantRef,
        merchantSession: built.merchantSession,
        timeStamp: built.timeStamp,
      }),
    );
  }

  it('rejects a completed callback on the HTTP route when nothing resolves the expected payment', async () => {
    const sisp = statelessSisp();

    const result = await sisp.handlers.handleCallback(
      request({ method: 'POST', path: '/sisp/callback', body: completedCallbackBody(sisp) }),
    );

    expect(result.type === 'redirect' ? result.location : '').toContain('verified=0');
    expect(result.type === 'redirect' ? result.location : '').toContain(
      'reason=expected_payment_missing',
    );
  });

  it('verifies the HTTP callback through the expectedPayment lookup', async () => {
    const sisp = statelessSisp(async () => ({ amount: 1500 }));

    const result = await sisp.handlers.handleCallback(
      request({ method: 'POST', path: '/sisp/callback', body: completedCallbackBody(sisp) }),
    );

    expect(result.type === 'redirect' ? result.location : '').toContain('verified=1');
  });
});
