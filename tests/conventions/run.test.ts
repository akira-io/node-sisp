import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkConventions,
  checkPullRequestText,
  formatFindings,
} from '../../scripts/conventions/run';
import { GitRepository } from '../helpers/git-repository';

let repository: GitRepository;

function check(pullRequestTitle = 'Add refunds') {
  return checkConventions({
    root: repository.path,
    base: 'main',
    head: 'HEAD',
    pullRequestTitle,
  });
}

beforeEach(() => {
  repository = new GitRepository();
  repository.commitFiles('chore: initial commit', {
    'src/refund.ts': 'export const refund = 1;\n',
    'tests/refund.test.ts': "export const covered = 'refund';\n",
  });
  repository.git('switch', '--quiet', '--create', 'feature');
});

afterEach(() => {
  repository.remove();
});

describe('checkConventions', () => {
  it('passes a branch that follows every convention', () => {
    repository.commitFiles('feat(payments)!: refund in thousandths', {
      'src/refund.ts': "export const refund = 'https://example.test/refund';\n",
      'tests/refund.test.ts': "export const covered = 'refund // thousandths';\n",
    });

    expect(check()).toEqual([]);
  });

  it('reports every violation in the branch', () => {
    repository.commitFiles('Refund in thousandths', {
      'src/refund.ts': '// Refunds are stored in thousandths.\nexport const refund = 1000;\n',
    });
    repository.commitFiles('docs: celebrate \u{1F389}', {
      'docs/refunds.md': 'Refunds \u{2705}\n',
    });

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
    symlinkSync('../docs', join(repository.path, 'src/docs-link'));
    repository.commitFiles('test: cover binary-looking sources', {
      'docs/refunds.md': 'Refunds\n',
      'src/refund.ts': '// Refunds.\nexport const refund = "\0";\n',
      'tests/refund.test.ts': "export const covered = 'yes';\n",
    });

    expect(formatFindings(check())).toBe('src/refund.ts:1: comment not allowed: // Refunds.');
  });

  it('checks a source file reached through a symlink', () => {
    repository.commitFiles('test: link a shared source', {
      'docs/refund.ts': '// Refunds are stored in thousandths.\nexport const refund = 1000;\n',
      'tests/refund.test.ts': "export const covered = 'yes';\n",
    });
    repository.git('rm', '--quiet', 'src/refund.ts');
    mkdirSync(join(repository.path, 'src'), { recursive: true });
    symlinkSync('../docs/refund.ts', join(repository.path, 'src/refund.ts'));
    repository.commitFiles('test: share the refund source', {});

    expect(formatFindings(check())).toBe(
      'src/refund.ts:1: comment not allowed: // Refunds are stored in thousandths.',
    );
  });

  it('skips binary files outside the code directories', () => {
    repository.commitFiles('test: add a binary fixture', {
      'tests/refund.test.ts': "export const covered = 'yes';\n",
      'assets/logo.png': Buffer.from([0x89, 0x00, 0xf0, 0x9f, 0x9a, 0x80]),
    });

    expect(check()).toEqual([]);
  });

  it('judges only the branch when the base moved on without a merge', () => {
    repository.git('switch', '--quiet', 'main');
    repository.commitFiles('Tidy refunds on main', {
      'src/refund.ts': 'export const refund = 2;\n',
    });
    repository.git('switch', '--quiet', 'feature');
    repository.commitFiles('docs: describe refunds', { 'docs/refunds.md': 'Refunds\n' });

    expect(check()).toEqual([]);
  });

  it('ignores merge commits from the base branch', () => {
    repository.git('switch', '--quiet', 'main');
    repository.commitFiles('docs: describe refunds', { 'docs/refunds.md': 'Refunds\n' });
    repository.git('switch', '--quiet', 'feature');
    repository.commitFiles('test: cover refunds', {
      'tests/refund.test.ts': "export const covered = 'yes';\n",
    });
    repository.git('merge', '--quiet', '--no-ff', '--no-edit', 'main');

    expect(check()).toEqual([]);
  });

  it('reports a missing head instead of throwing', () => {
    expect(checkConventions({ root: repository.path, base: 'main', head: 'missing' })).toEqual([
      {
        location: 'commit range',
        message: 'missing not found; fetch it or set CONVENTIONS_BASE and CONVENTIONS_HEAD',
      },
    ]);
  });

  it('reports a missing base instead of skipping the commit checks', () => {
    expect(checkConventions({ root: repository.path, base: 'origin/main', head: 'HEAD' })).toEqual([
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
