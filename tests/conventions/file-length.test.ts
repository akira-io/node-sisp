import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const biomeBinary = join(repositoryRoot, 'node_modules/.bin/biome');

let workspace: string;

function sourceWithLines(lineCount: number): string {
  return `${Array.from({ length: lineCount }, (_, index) => `export const value${index} = ${index};`).join('\n')}\n`;
}

function writeWorkspaceFile(path: string, contents: string): void {
  const absolutePath = join(workspace, path);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, contents);
}

function lintFile(path: string) {
  const result = spawnSync(biomeBinary, ['lint', '--no-errors-on-unmatched', path], {
    cwd: workspace,
    encoding: 'utf8',
  });

  return {
    blocked: result.status !== 0,
    flagged: `${result.stdout}${result.stderr}`.includes(
      `${path}:1:1 lint/style/noExcessiveLinesPerFile`,
    ),
  };
}

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), 'sisp-file-length-'));
  const configuration = JSON.parse(readFileSync(join(repositoryRoot, 'biome.json'), 'utf8'));
  configuration.vcs = { enabled: false };
  writeWorkspaceFile('biome.json', JSON.stringify(configuration));
  writeWorkspaceFile('src/at-limit.ts', sourceWithLines(300));
  writeWorkspaceFile('src/over-limit.ts', sourceWithLines(301));
  writeWorkspaceFile('tests/over-limit.test.ts', sourceWithLines(301));
  writeWorkspaceFile('src/support/over-limit.generated.ts', sourceWithLines(301));
  writeWorkspaceFile('tests/fixtures/over-limit.generated.ts', sourceWithLines(301));
});

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

describe('file length limit', () => {
  it('rejects a source file above 300 lines', () => {
    expect(lintFile('src/over-limit.ts')).toEqual({ blocked: true, flagged: true });
  });

  it('rejects a test file above 300 lines', () => {
    expect(lintFile('tests/over-limit.test.ts')).toEqual({ blocked: true, flagged: true });
  });

  it('accepts a file of exactly 300 lines', () => {
    expect(lintFile('src/at-limit.ts')).toEqual({ blocked: false, flagged: false });
  });

  it('ignores generated files wherever they live', () => {
    expect(lintFile('tests/fixtures/over-limit.generated.ts')).toEqual({
      blocked: false,
      flagged: false,
    });
    expect(lintFile('src/support/over-limit.generated.ts')).toEqual({
      blocked: false,
      flagged: false,
    });
  });
});
