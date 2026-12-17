import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkCommitHeader, conventionalTypes } from '../../scripts/conventions/commit-messages';

const types = conventionalTypes(readFileSync('cliff.toml', 'utf8'));

function headerIsValid(message: string): boolean {
  return checkCommitHeader({ sha: '0123456789abcdef', message }, types).length === 0;
}

describe('conventionalTypes', () => {
  it('reads the commit types from the git-cliff parsers', () => {
    expect(types).toEqual([
      'feat',
      'fix',
      'perf',
      'refactor',
      'docs',
      'style',
      'test',
      'ci',
      'chore',
    ]);
  });
});

describe('checkCommitHeader', () => {
  it.each([
    'feat: add refunds',
    'fix(payments): send the stored token when a payment is retried',
    'refactor!: drop the legacy envelope',
    'feat(storage)!: rename the transactions table',
    'chore(release): 1.0.0\n\nBody text.',
  ])('accepts %j', (message) => {
    expect(headerIsValid(message)).toBe(true);
  });

  it.each([
    'Exercise Knex and Prisma storage contracts on PostgreSQL',
    'build: bump tsup',
    'Feat: add refunds',
    'feat:add refunds',
    'feat(): add refunds',
    'feat add refunds',
    'feat!:',
    'WIP feat: add refunds',
    'Revert "feat: add refunds"',
  ])('rejects %j', (message) => {
    expect(headerIsValid(message)).toBe(false);
  });

  it('names the commit and the header in the finding', () => {
    expect(checkCommitHeader({ sha: '0123456789abcdef', message: 'wip' }, types)).toEqual([
      {
        location: 'commit 0123456',
        message: expect.stringContaining('"wip" is not a Conventional Commit header'),
      },
    ]);
  });
});
