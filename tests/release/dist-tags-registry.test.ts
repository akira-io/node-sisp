import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDistTagsWithNpm } from '../../scripts/dist-tags/registry';

let directory: string;

function installNpmStub(body: string): void {
  writeFileSync(join(directory, 'npm'), `#!/bin/sh\n${body}\n`);
  chmodSync(join(directory, 'npm'), 0o755);
  vi.stubEnv('PATH', `${directory}:${process.env.PATH ?? ''}`);
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'dist-tags-registry-'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});

describe('readDistTagsWithNpm', () => {
  it('asks npm for the dist-tags as JSON, bypassing its local cache', () => {
    installNpmStub(
      `printf '%s' "$*" > "${join(directory, 'arguments')}"\nprintf '{"latest":"1.0.0"}'`,
    );

    expect(readDistTagsWithNpm('@akira-io/sisp', 5_000)).toBe('{"latest":"1.0.0"}');
    expect(readFileSync(join(directory, 'arguments'), 'utf8')).toBe(
      'view @akira-io/sisp dist-tags --json --prefer-online',
    );
  });

  it('gives up on a call that hangs past the timeout', () => {
    installNpmStub('exec sleep 5');

    const startedAt = Date.now();

    expect(() => readDistTagsWithNpm('@akira-io/sisp', 200)).toThrow(/ETIMEDOUT/);
    expect(Date.now() - startedAt).toBeLessThan(4_000);
  });
});
