import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GitRepository, isolatedEnvironment } from '../helpers/git-repository';

const entryPoint = resolve(import.meta.dirname, '../../scripts/check-conventions.ts');
const [nodeMajor = 0, nodeMinor = 0] = process.versions.node.split('.').map(Number);
const supportsTypeStripping = nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 6);

let repository: GitRepository;

function runCli(environment: NodeJS.ProcessEnv) {
  return spawnSync(
    process.execPath,
    ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', entryPoint],
    {
      cwd: repository.path,
      encoding: 'utf8',
      env: { ...isolatedEnvironment, ...environment },
    },
  );
}

beforeEach(() => {
  repository = new GitRepository();
  repository.commitFiles('chore: initial commit', { 'README.md': 'Refunds\n' });
  repository.git('switch', '--quiet', '--create', 'feature');
  repository.commitFiles('docs: describe refunds', { 'README.md': 'Refunds in thousandths\n' });
});

afterEach(() => {
  repository.remove();
});

describe.skipIf(!supportsTypeStripping)('check-conventions', () => {
  it('exits cleanly when the range follows the conventions', () => {
    const result = runCli({ CONVENTIONS_BASE: 'main', CONVENTIONS_HEAD: 'feature' });

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('Conventions check passed.\n');
  });

  it('fails and lists the findings from the range and the pull request text', () => {
    const result = runCli({
      CONVENTIONS_BASE: 'main',
      CONVENTIONS_HEAD: 'feature',
      PR_TITLE: 'Refunds \u{1F680}',
      PR_BODY: 'Done \u{2705}',
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toBe(
      [
        'pull request title:1: emoji not allowed',
        'pull request body:1: emoji not allowed',
        '',
        '2 convention violation(s).',
        '',
      ].join('\n'),
    );
  });

  it('defaults to origin/main and reports it when the base is missing', () => {
    const result = runCli({});

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('commit range: origin/main not found');
  });
});
