import { createServer, type RequestListener, type Server } from 'node:http';
import { Server as TlsServer } from 'node:tls';
import supertest from 'supertest';

type SupertestTarget = Parameters<typeof supertest>[0];
type SupertestClient = ReturnType<typeof supertest>;

const TestBase = supertest.Test;

/**
 * Supertest subclass that binds ephemeral servers explicitly to `127.0.0.1`
 * instead of `supertest`'s default `server.listen(0)` (wildcard `::`).
 *
 * On macOS, binding `::` on an ephemeral port can select a port already bound
 * on `127.0.0.1` by another process, causing `supertest`'s `127.0.0.1:<port>`
 * client request to hit that unrelated listener instead of the test server.
 */
class LoopbackTest extends TestBase {
  declare _server?: Server;
  private readonly targetApp: Exclude<SupertestTarget, string>;
  private readonly targetPath: string;

  constructor(app: Exclude<SupertestTarget, string>, method: string, path: string) {
    super('http://127.0.0.1:0', method, path);
    this.targetApp = app;
    this.targetPath = path;
  }

  override end(fn?: (err: unknown, res: supertest.Response) => void): this {
    const server: Server =
      typeof this.targetApp === 'function'
        ? createServer(this.targetApp as RequestListener)
        : (this.targetApp as Server);

    const existing = server.address();

    if (existing && typeof existing === 'object') {
      const host = existing.address === '::' || existing.address === '::1' ? '[::1]' : '127.0.0.1';
      const protocol = server instanceof TlsServer ? 'https' : 'http';
      this.url = `${protocol}://${host}:${existing.port}${this.targetPath}`;

      return super.end(fn);
    }

    const onListenError = (err: Error) => {
      if (fn) {
        fn(err, undefined as unknown as supertest.Response);
      }
    };

    server.once('error', onListenError);

    this._server = server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', onListenError);
      const addr = server.address();

      if (!addr || typeof addr === 'string') {
        onListenError(new Error('Expected TCP address after listening on 127.0.0.1'));

        return;
      }

      const protocol = server instanceof TlsServer ? 'https' : 'http';
      this.url = `${protocol}://127.0.0.1:${addr.port}${this.targetPath}`;
      super.end(fn);
    });

    return this;
  }
}

const HTTP_METHODS = Object.keys(supertest('http://127.0.0.1:0'));

export function request(target: SupertestTarget): SupertestClient {
  if (typeof target === 'string') {
    return supertest(target);
  }

  const client: Record<string, (url: string) => supertest.Test> = {};

  for (const method of HTTP_METHODS) {
    const httpMethod = method === 'del' ? 'delete' : method;
    client[method] = (url: string) => new LoopbackTest(target, httpMethod, url);
  }

  return client as unknown as SupertestClient;
}
