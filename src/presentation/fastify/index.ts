import formbody from '@fastify/formbody';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import qs from 'qs';
import type { Sisp } from '../../application/sisp';
import type { StatelessSisp } from '../../application/stateless-sisp';
import type { HttpRequestInfo } from '../../infrastructure/http/request-info';
import type { HttpResult } from '../../infrastructure/http/results';

export interface SispFastifyOptions {
  sisp: Sisp;
  authorizeRefund?: (request: FastifyRequest) => boolean | Promise<boolean>;
  authorizeTransactionStatus?: (request: FastifyRequest) => boolean | Promise<boolean>;
}

export interface StatelessSispFastifyOptions {
  sisp: StatelessSisp;
}

export async function sispFastifyPlugin(
  fastify: FastifyInstance,
  options: SispFastifyOptions,
): Promise<void> {
  const { sisp } = options;
  const authorizeRefund = options.authorizeRefund ?? (() => false);
  const authorizeTransactionStatus = options.authorizeTransactionStatus ?? (() => true);

  if (!fastify.hasContentTypeParser('application/x-www-form-urlencoded')) {
    await fastify.register(formbody, {
      parser: (body) => qs.parse(body) as Record<string, unknown>,
    });
  }

  fastify.post(
    '/payment',
    route((request) => sisp.handlers.handlePayment(request)),
  );
  fastify.post(
    '/payment/intent',
    route((request) => sisp.handlers.handlePaymentIntent(request)),
  );
  fastify.get(
    '/callback',
    route((request) => sisp.handlers.handleCallback(request)),
  );
  fastify.post(
    '/callback',
    route((request) => sisp.handlers.handleCallback(request)),
  );
  fastify.get(
    '/tokens/callback',
    route((request) => sisp.handlers.handleTokenCallback(request)),
  );
  fastify.post(
    '/tokens/callback',
    route((request) => sisp.handlers.handleTokenCallback(request)),
  );
  fastify.get(
    '/retry-payment',
    route((request) => sisp.handlers.handleRetryPayment(request)),
  );
  fastify.post(
    '/retry-payment',
    route((request) => sisp.handlers.handleRetryPayment(request)),
  );
  fastify.get(
    '/cancel',
    route((request) => sisp.handlers.handleCancel(request)),
  );
  fastify.get(
    '/sandbox',
    route((request) => sisp.handlers.handleSandbox(request)),
  );
  fastify.post(
    '/sandbox',
    route((request) => sisp.handlers.handleSandbox(request)),
  );
  fastify.get(
    '/countries',
    route(() => Promise.resolve(sisp.handlers.handleCountries())),
  );

  fastify.get('/transactions/:ref', async (request, reply) => {
    const { ref } = request.params as { ref: string };

    send(
      reply,
      await sisp.handlers.handleTransactionStatus(toRequestInfo(request), ref, () =>
        authorizeTransactionStatus(request),
      ),
    );
  });

  fastify.post('/refund/:transaction', async (request, reply) => {
    const { transaction } = request.params as { transaction: string };

    send(
      reply,
      await sisp.handlers.handleRefund(toRequestInfo(request), Number(transaction), () =>
        authorizeRefund(request),
      ),
    );
  });
}

export async function statelessSispFastifyPlugin(
  fastify: FastifyInstance,
  options: StatelessSispFastifyOptions,
): Promise<void> {
  const { sisp } = options;

  if (!fastify.hasContentTypeParser('application/x-www-form-urlencoded')) {
    await fastify.register(formbody, {
      parser: (body) => qs.parse(body) as Record<string, unknown>,
    });
  }

  if (sisp.correlationConfigured) {
    fastify.post(
      '/payment',
      route((request) => sisp.handlers.handlePayment(request)),
    );
    fastify.post(
      '/payment/intent',
      route((request) => sisp.handlers.handlePaymentIntent(request)),
    );
  }

  fastify.post(
    '/callback',
    route((request) => sisp.handlers.handleCallback(request)),
  );

  if (sisp.config.appKey !== null && sisp.config.appKey !== '') {
    fastify.get(
      '/callback',
      route((request) => sisp.handlers.handleCallback(request)),
    );
  }

  if (sisp.config.sandbox) {
    fastify.get(
      '/sandbox',
      route((request) => sisp.handlers.handleSandbox(request)),
    );
    fastify.post(
      '/sandbox',
      route((request) => sisp.handlers.handleSandbox(request)),
    );
  }

  fastify.get(
    '/countries',
    route(() => Promise.resolve(sisp.handlers.handleCountries())),
  );
}

function route(
  handler: (request: HttpRequestInfo) => Promise<HttpResult>,
): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (request, reply) => {
    send(reply, await handler(toRequestInfo(request)));
  };
}

function toRequestInfo(request: FastifyRequest): HttpRequestInfo {
  return {
    ip: request.ip,
    method: request.method,
    path: request.url.split('?')[0] ?? request.url,
    headers: request.headers,
    query: (request.query ?? {}) as Record<string, unknown>,
    body: isRecord(request.body) ? request.body : {},
  };
}

function send(reply: FastifyReply, result: HttpResult): void {
  if (result.type === 'redirect') {
    reply.redirect(result.location);

    return;
  }

  if (result.type === 'html') {
    reply
      .headers(result.headers)
      .status(result.status)
      .type('text/html; charset=utf-8')
      .send(result.html);

    return;
  }

  reply.status(result.status).send(result.data);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
