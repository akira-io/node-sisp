import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REGISTRY_POLLING_DEFAULTS } from '../../scripts/dist-tags/verify';
import { runTypeScriptScript, supportsTypeStripping } from '../helpers/typescript-script';

const workflow = readFileSync('.github/workflows/publish.yml', 'utf8');
const entryPoint = resolve(import.meta.dirname, '../../scripts/verify-dist-tags.ts');

const NPM_STUB = `#!/bin/sh
printf '%s\\n' "$*" >> "$NPM_STUB_CALLS"
printf '%s' "$NPM_STUB_DIST_TAGS"
`;

function stepBlock(name: string): string {
  const start = workflow.indexOf(`      - name: ${name}\n`);
  const next = workflow.indexOf('\n      - ', start + 1);

  return start === -1 ? '' : workflow.slice(start, next === -1 ? undefined : next);
}

let directory: string;

function runVerification(distTags: string, environment: NodeJS.ProcessEnv = {}) {
  const result = runTypeScriptScript(entryPoint, directory, {
    PATH: `${join(directory, 'bin')}:${process.env.PATH ?? ''}`,
    NPM_STUB_CALLS: join(directory, 'npm-calls'),
    NPM_STUB_DIST_TAGS: distTags,
    DIST_TAG: 'latest',
    DIST_TAG_DELAY_MS: '0',
    ...environment,
  });

  return { ...result, npmCalls: readFileSync(join(directory, 'npm-calls'), 'utf8') };
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'verify-dist-tags-'));
  mkdirSync(join(directory, 'bin'));
  writeFileSync(join(directory, 'bin', 'npm'), NPM_STUB);
  chmodSync(join(directory, 'bin', 'npm'), 0o755);
  writeFileSync(join(directory, 'npm-calls'), '');
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({ name: '@akira-io/sisp', version: '1.0.0-beta.8' }),
  );
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('publish workflow', () => {
  it('verifies the dist-tags right after publishing, without credentials', () => {
    const verification = stepBlock('Verify npm dist-tags');

    expect(workflow.indexOf('- name: Verify npm dist-tags')).toBeGreaterThan(
      workflow.indexOf('- name: Publish to npm'),
    );
    expect(verification).not.toContain('if:');
    expect(verification).toContain('DIST_TAG: $' + '{{ steps.dist_tag.outputs.tag }}');
    expect(verification).toContain('scripts/verify-dist-tags.ts');
    expect(verification).not.toMatch(/secrets\.|TOKEN|npm (?:dist-tag (?:add|rm)|login|publish)/);
  });

  it('gives the registry polling room to finish inside the step timeout', () => {
    const timeoutMinutes = Number(
      /timeout-minutes: (\d+)/.exec(stepBlock('Verify npm dist-tags'))?.[1],
    );
    const { attempts, delayMilliseconds, readTimeoutMilliseconds } = REGISTRY_POLLING_DEFAULTS;
    const worstCase = attempts * readTimeoutMilliseconds + (attempts - 1) * delayMilliseconds;

    expect((attempts - 1) * delayMilliseconds).toBeGreaterThan(5 * 60_000);
    expect(worstCase).toBeLessThan(timeoutMinutes * 60_000);
  });

  it('pins every action to a commit SHA', () => {
    const uses = [...workflow.matchAll(/uses: (\S+)/g)].map(([, action]) => action);

    expect(uses.length).toBeGreaterThan(0);
    expect(uses.filter((action) => !/@[0-9a-f]{40}$/.test(action ?? ''))).toEqual([]);
  });
});

describe.skipIf(!supportsTypeStripping)('verify-dist-tags', () => {
  it('reads the dist-tags anonymously and passes when latest is the published version', () => {
    const result = runVerification('{"latest":"1.0.0-beta.8"}');

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('dist-tags of @akira-io/sisp are consistent with 1.0.0-beta.8.\n');
    expect(result.npmCalls).toBe('view @akira-io/sisp dist-tags --json --prefer-online\n');
  });

  it('fails the job and prints the removal command for a stale beta', () => {
    const result = runVerification('{"latest":"1.0.0-beta.8","beta":"1.0.0-beta.7"}');

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('::error::dist-tag "beta" points at 1.0.0-beta.7');
    expect(result.stderr).toContain('npm dist-tag rm @akira-io/sisp beta\n');
  });

  it('fails after the configured attempts when the registry answers garbage', () => {
    const result = runVerification('not json', { DIST_TAG_ATTEMPTS: '2' });

    expect(result.status).toBe(1);
    expect(result.npmCalls.trim().split('\n')).toHaveLength(2);
    expect(result.stderr).toContain('Inspect them: npm view @akira-io/sisp dist-tags --json');
  });

  it('checks the dist-tag the publication used, not latest', () => {
    writeFileSync(
      join(directory, 'package.json'),
      JSON.stringify({ name: '@akira-io/sisp', version: '1.1.0-beta.2' }),
    );

    const result = runVerification('{"latest":"1.0.0","beta":"1.1.0-beta.2"}', {
      DIST_TAG: 'beta',
    });

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('dist-tags of @akira-io/sisp are consistent with 1.1.0-beta.2.\n');
  });

  it('refuses to run without the dist-tag of the publication', () => {
    const result = runVerification('{"latest":"1.0.0-beta.8"}', { DIST_TAG: '' });

    expect(result.status).toBe(1);
    expect(result.stderr).toBe('::error::DIST_TAG is not set.\n');
    expect(result.npmCalls).toBe('');
  });
});
