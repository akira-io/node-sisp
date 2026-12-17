import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import express from 'express';
import Fastify from 'fastify';
import qs from 'qs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStatelessSisp } from '../../src/application/create-stateless-sisp';
import type { Sisp } from '../../src/application/sisp';
import { CallbackRejectionReasons } from '../../src/domain/enums/callback-rejection-reason';
import { TokenStatus } from '../../src/domain/enums/token-status';
import { callbackPayloadToFormFields } from '../../src/domain/value-objects/callback-payload';
import { sispRoutes, statelessSispRoutes } from '../../src/presentation/express';
import { sispFastifyPlugin, statelessSispFastifyPlugin } from '../../src/presentation/fastify';
import { SispModule, StatelessSispModule } from '../../src/presentation/nest';
import { request } from '../helpers/request';
import { settledTransaction } from '../helpers/side-effect-sisp';
import {
  createTokenSisp,
  ISSUED_TOKEN,
  type PendingEnrollment,
  pendingEnrollment,
  type RecordedEvent,
  recordEvents,
  signedEnrollmentBody,
  TOKEN_POS_AUT_CODE,
  TOKEN_POS_ID,
} from '../helpers/token-enrollment-callback';
import { signedCallback } from '../pipelines/callback-pipeline-harness';

let sisp: Sisp;
let enrollment: PendingEnrollment;
let events: RecordedEvent[];

beforeEach(async () => {
  sisp = await createTokenSisp();
  enrollment = await pendingEnrollment(sisp);
  events = recordEvents(sisp);
});

afterEach(async () => {
  await sisp.destroy();
});

function statelessSisp() {
  return createStatelessSisp({
    posId: TOKEN_POS_ID,
    posAutCode: TOKEN_POS_AUT_CODE,
    sandbox: true,
    appKey: 'token-callback-app-key',
    baseUrl: 'https://shop.test',
  });
}

async function expectActivated(): Promise<void> {
  expect((await sisp.storage.tokens.findById(enrollment.id))?.status).toBe(TokenStatus.Active);
}

describe('express', () => {
  function app(): express.Express {
    const server = express();
    server.use('/sisp', sispRoutes(sisp));

    return server;
  }

  it('settles a POST to /tokens/callback and redirects', async () => {
    const response = await request(app())
      .post('/sisp/tokens/callback')
      .type('form')
      .send(signedEnrollmentBody(enrollment))
      .expect(302);

    expect(response.headers.location).toBe(sisp.config.redirectUrl);
    expect(JSON.stringify([response.headers, response.text])).not.toContain(ISSUED_TOKEN);
    await expectActivated();
  });

  it('redirects a GET on /tokens/callback', async () => {
    const response = await request(app()).get('/sisp/tokens/callback').expect(302);

    expect(response.headers.location).toBe(sisp.config.redirectUrl);
  });

  it('has no token callback route in stateless mode', async () => {
    const server = express();
    server.use('/sisp', statelessSispRoutes(statelessSisp()));

    await request(server).post('/sisp/tokens/callback').type('form').send({}).expect(404);
  });
});

describe('fastify', () => {
  it('settles a POST to /tokens/callback and redirects', async () => {
    const app = Fastify();
    await app.register(sispFastifyPlugin, { sisp, prefix: '/sisp' });

    const response = await app.inject({
      method: 'POST',
      url: '/sisp/tokens/callback',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: qs.stringify(signedEnrollmentBody(enrollment)),
    });
    const redirected = await app.inject({ method: 'GET', url: '/sisp/tokens/callback' });
    await app.close();

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(sisp.config.redirectUrl);
    expect(redirected.statusCode).toBe(302);
    await expectActivated();
  });

  it('has no token callback route in stateless mode', async () => {
    const app = Fastify();
    await app.register(statelessSispFastifyPlugin, { sisp: statelessSisp(), prefix: '/sisp' });

    const response = await app.inject({ method: 'POST', url: '/sisp/tokens/callback' });
    await app.close();

    expect(response.statusCode).toBe(404);
  });
});

describe('nest', () => {
  it('settles a POST to /tokens/callback and redirects', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SispModule.forRoot({ sisp })],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();

    const response = await request(app.getHttpServer())
      .post('/sisp/tokens/callback')
      .type('form')
      .send(signedEnrollmentBody(enrollment));
    const redirected = await request(app.getHttpServer()).get('/sisp/tokens/callback');
    await app.close();

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe(sisp.config.redirectUrl);
    expect(redirected.status).toBe(302);
    await expectActivated();
  });

  it('has no token callback route in stateless mode', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [StatelessSispModule.forRoot({ sisp: statelessSisp() })],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();

    const response = await request(app.getHttpServer()).post('/sisp/tokens/callback').send({});
    await app.close();

    expect(response.status).toBe(404);
  });
});

describe('the payment callback route', () => {
  it('keeps rejecting an A as an unsupported token lifecycle callback', async () => {
    await settledTransaction(sisp, 'R20260612100000', 'S20260612100000');
    const server = express();
    server.use('/sisp', sispRoutes(sisp));
    const payload = signedCallback({ messageType: 'A' }, ['transactionCode']);

    await request(server)
      .post('/sisp/callback')
      .type('form')
      .send(callbackPayloadToFormFields(payload))
      .expect(302);

    expect(events).toEqual([
      {
        name: 'callback:rejected',
        event: {
          payload,
          status: null,
          reason: CallbackRejectionReasons.UnsupportedTokenLifecycle,
        },
      },
    ]);
  });

  it('never settles an enrollment response posted to it', async () => {
    const server = express();
    server.use('/sisp', sispRoutes(sisp));

    await request(server)
      .post('/sisp/callback')
      .type('form')
      .send(signedEnrollmentBody(enrollment))
      .expect(302);

    expect((await sisp.storage.tokens.findById(enrollment.id))?.status).toBe(TokenStatus.Pending);
    expect(events.map(({ name }) => name)).not.toContain('token:enrolled');
  });
});
