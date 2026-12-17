import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conventionalTypes } from '../../scripts/conventions/commit-messages';

const BETA_4_COMMIT = '98b6fd82fdc454239cdf65ebc9eb105f09596809';

const cliffConfiguration = readFileSync('cliff.toml', 'utf8');
const changelog = readFileSync('CHANGELOG.md', 'utf8');

function commitParsers(): string[] {
  const start = cliffConfiguration.indexOf('commit_parsers = [');
  const end = cliffConfiguration.indexOf(']\n', start);

  return cliffConfiguration
    .slice(start, end)
    .split('\n')
    .slice(1)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{'));
}

function releaseSection(version: string): string {
  const start = changelog.indexOf(`## [${version}]`);
  const next = changelog.indexOf('\n## [', start + 1);

  return changelog.slice(start, next === -1 ? undefined : next);
}

describe('changelog configuration', () => {
  it('renders the only change of 1.0.0-beta.4 even though ci commits are skipped', () => {
    const parsers = commitParsers();
    const beta4Parser = parsers.findIndex((parser) => parser.includes(`sha = "${BETA_4_COMMIT}"`));
    const ciSkipParser = parsers.findIndex((parser) => parser.includes('message = "^ci"'));

    expect(beta4Parser).toBeGreaterThanOrEqual(0);
    expect(parsers[beta4Parser]).toBe(`{ sha = "${BETA_4_COMMIT}", group = "Build & CI/CD" },`);
    expect(beta4Parser).toBeLessThan(ciSkipParser);
  });

  it('carries the 1.0.0-beta.4 section under the group its commit parser renders', () => {
    expect(releaseSection('1.0.0-beta.4')).toBe(
      [
        '## [1.0.0-beta.4](https://github.com/akira-io/node-sisp/compare/v1.0.0-beta.3...v1.0.0-beta.4) (2026-06-30)',
        '',
        '### Build & CI/CD',
        '',
        `- **publish:** Publish prereleases under the beta dist-tag ([98b6fd8](https://github.com/akira-io/node-sisp/commit/${BETA_4_COMMIT}))`,
        '',
      ].join('\n'),
    );
  });

  it('leaves the accepted commit types unchanged', () => {
    expect(conventionalTypes(cliffConfiguration)).toEqual([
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
