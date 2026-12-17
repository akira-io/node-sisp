import { describe, expect, it } from 'vitest';
import { isLoopbackHttpUrl } from '../../src/support/urls';

describe('isLoopbackHttpUrl', () => {
  it.each([
    ['localhost', 'http://localhost/status'],
    ['localhost with a port', 'http://localhost:8080/status'],
    ['IPv4 loopback', 'http://127.0.0.1/status'],
    ['IPv4 loopback with a port', 'http://127.0.0.1:3000/status'],
    ['IPv6 loopback', 'http://[::1]/status'],
    ['IPv6 loopback with a port', 'http://[::1]:3000/status'],
    ['uppercase localhost', 'http://LOCALHOST/status'],
  ])('accepts %s over plain HTTP', (_label, url) => {
    expect(isLoopbackHttpUrl(url)).toBe(true);
  });

  it.each([
    ['HTTPS to localhost', 'https://localhost/status'],
    ['a public host', 'http://example.com/status'],
    ['another IPv4 loopback address', 'http://127.0.0.2/status'],
    ['the wildcard address', 'http://0.0.0.0/status'],
    ['a host that starts with localhost', 'http://localhost.example.com/status'],
    ['a host that starts with the loopback address', 'http://127.0.0.1.nip.io/status'],
    ['credentials naming localhost', 'http://localhost@example.com/status'],
    ['a fragment naming localhost', 'http://example.com#@localhost'],
    ['a non-HTTP scheme', 'ftp://localhost/status'],
    ['a relative path', '/status'],
    ['an empty string', ''],
  ])('rejects %s', (_label, url) => {
    expect(isLoopbackHttpUrl(url)).toBe(false);
  });
});
