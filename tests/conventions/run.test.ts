import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkConventions,
  checkPullRequestText,
  formatFindings,
} from '../../scripts/conventions/run';

let repository: string;

const isolatedEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);

function git(...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args],
    {
      cwd: repository,
      encoding: 'utf8',
      env: {
        ...isolatedEnvironment,
        GIT_AUTHOR_NAME: 'Contributor',
        GIT_AUTHOR_EMAIL: 'contributor@example.test',
        GIT_COMMITTER_NAME: 'Contributor',
        GIT_COMMITTER_EMAIL: 'contributor@example.test',
      },
    },
  ).trim();
}

function writeRepositoryFile(path: string, contents: string): void {
  const absolutePath = join(repository, path);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, contents);
}

function commitFiles(message: string, files: Record<string, string>): void {
  for (const [path, contents] of Object.entries(files)) {
    writeRepositoryFile(path, contents);
  }

  git('add', '--all');
  git('commit', '--quiet', '--message', message);
}

function check(pullRequestTitle = 'Add refunds') {
  return checkConventions({ root: repository, base: 'main', head: 'HEAD', pullRequestTitle });
}

beforeEach(() => {
  repository = mkdtempSync(join(tmpdir(), 'sisp-conventions-'));
  git('init', '--quiet', '--initial-branch=main');
  copyFileSync('cliff.toml', join(repository, 'cliff.toml'));
  commitFiles('chore: initial commit', {
    'src/refund.ts': 'export const refund = 1;\n',
    'tests/refund.test.ts': "export const covered = 'refund';\n",
  });
  git('switch', '--quiet', '--create', 'feature');
});

afterEach(() => {
  rmSync(repository, { recursive: true, force: true });
});

describe('checkConventions', () => {
  it('passes a branch that follows every convention', () => {
    commitFiles('feat(payments)!: refund in thousandths', {
      'src/refund.ts': "export const refund = 'https://example.test/refund';\n",
      'tests/refund.test.ts': "export const covered = 'refund // thousandths';\n",
    });

    expect(check()).toEqual([]);
  });

  it('reports every violation in the branch', () => {
    commitFiles('Refund in thousandths', {
      'src/refund.ts': '// Refunds are stored in thousandths.\nexport const refund = 1000;\n',
    });
    commitFiles('docs: celebrate \u{1F389}', { 'docs/refunds.md': 'Refunds \u{2705}\n' });

    expect(formatFindings(check('Refunds \u{1F680}')).split('\n')).toEqual([
      'docs/refunds.md:1: emoji not allowed',
      'src/refund.ts:1: comment not allowed: // Refunds are stored in thousandths.',
      expect.stringMatching(/^commit [0-9a-f]{7}:1: emoji not allowed$/),
      expect.stringMatching(/^commit [0-9a-f]{7}: "Refund in thousandths" is not a Conventional/),
      'changed files: src/ changes without any change under tests/',
      'pull request title:1: emoji not allowed',
    ]);
  });

  it('skips symlinks and still checks code files that contain null bytes', () => {
    symlinkSync('../docs', join(repository, 'src/docs-link'));
    commitFiles('test: cover binary-looking sources', {
      'docs/refunds.md': 'Refunds\n',
      'src/refund.ts': '// Refunds.\nexport const refund = "\0";\n',
      'tests/refund.test.ts': "export const covered = 'yes';\n",
    });

    expect(formatFindings(check())).toBe('src/refund.ts:1: comment not allowed: // Refunds.');
  });

  it('ignores merge commits from the base branch', () => {
    git('switch', '--quiet', 'main');
    commitFiles('docs: describe refunds', { 'docs/refunds.md': 'Refunds\n' });
    git('switch', '--quiet', 'feature');
    commitFiles('test: cover refunds', {
      'tests/refund.test.ts': "export const covered = 'yes';\n",
    });
    git('merge', '--quiet', '--no-ff', '--no-edit', 'main');

    expect(check()).toEqual([]);
  });

  it('reports a missing base instead of skipping the commit checks', () => {
    expect(checkConventions({ root: repository, base: 'origin/main', head: 'HEAD' })).toEqual([
      {
        location: 'commit range',
        message: 'origin/main not found; fetch it or set CONVENTIONS_BASE and CONVENTIONS_HEAD',
      },
    ]);
  });
});

describe('checkPullRequestText', () => {
  it('checks the title and every line of the body', () => {
    expect(checkPullRequestText('Refunds', 'Summary\n\nDone \u{2705}')).toEqual([
      { location: 'pull request body:3', message: 'emoji not allowed' },
    ]);
  });
});
