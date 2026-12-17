import { describe, expect, it } from 'vitest';
import { findDisallowedComments, isCommentCheckedPath } from '../../scripts/conventions/comments';

function interpolation(expression: string): string {
  return `$\{${expression}}`;
}

function commentLines(source: string, path = 'src/sample.ts'): string[] {
  return findDisallowedComments(path, source).map(({ location }) => location);
}

describe('findDisallowedComments', () => {
  it.each([
    [
      'a line comment',
      'const total = 1;\n// adds the totals\nexport { total };\n',
      ['src/sample.ts:2'],
    ],
    ['a block comment', '/* totals */\nexport const total = 1;\n', ['src/sample.ts:1']],
    ['a docblock', '/**\n * Totals.\n */\nexport const total = 1;\n', ['src/sample.ts:1']],
    ['a trailing comment', 'export const total = 1; // one\n', ['src/sample.ts:1']],
    [
      'a comment before a closing brace',
      'export function total() {\n  return 1;\n  // unreachable\n}\n',
      ['src/sample.ts:3'],
    ],
    ['a comment at the end of the file', 'export const total = 1;\n// end\n', ['src/sample.ts:2']],
    [
      'a comment inside an expression',
      `export const total = \`${interpolation('1 /* one */')}\`;\n`,
      ['src/sample.ts:1'],
    ],
    [
      'a TODO that is not the first word',
      '// see TODO: x\nexport const a = 1;\n',
      ['src/sample.ts:1'],
    ],
    ['a TODO without a colon', '// TODO drop this\nexport const a = 1;\n', ['src/sample.ts:1']],
    [
      'narration behind a v8 prefix',
      '// v8 ignore this, refunds are odd\nexport const a = 1;\n',
      ['src/sample.ts:1'],
    ],
    [
      'narration dressed as a reference',
      '/// <reference-notes> refunds\nexport const a = 1;\n',
      ['src/sample.ts:1'],
    ],
    [
      'a word that only starts like biome-ignore',
      '// biome-ignored\nexport const a = 1;\n',
      ['src/sample.ts:1'],
    ],
  ])('flags %s', (_, source, expected) => {
    expect(commentLines(source)).toEqual(expected);
  });

  it.each([
    ['TODO', '// TODO: drop after the next major\nexport const total = 1;\n'],
    ['FIXME', '// FIXME: rounding\nexport const total = 1;\n'],
    [
      'biome-ignore',
      '// biome-ignore lint/suspicious/noExplicitAny: fixture\nexport const total: any = 1;\n',
    ],
    ['@ts-expect-error', '// @ts-expect-error wrong on purpose\nexport const total: string = 1;\n'],
    ['@ts-ignore', '// @ts-ignore legacy\nexport const total: string = 1;\n'],
    ['a shebang', '#!/usr/bin/env node\nexport const total = 1;\n'],
    ['a triple-slash directive', '/// <reference types="node" />\nexport const total = 1;\n'],
    ['a coverage pragma', '/* v8 ignore next */\nexport const total = 1;\n'],
  ])('allows %s', (_, source) => {
    expect(commentLines(source)).toEqual([]);
  });

  it.each([
    ['a string with slashes', "export const separator = '//';\n"],
    ['a URL', "export const endpoint = 'https://comerciante.vinti4.cv/pos';\n"],
    ['a block marker in a string', "export const marker = '/* not a comment */';\n"],
    ['a template literal', `export const url = \`https://${interpolation('host')}/path // x\`;\n`],
    ['a regular expression', 'export const slashes = /\\/\\/+/g;\n'],
    ['division', 'export const ratio = total / count / 2;\n'],
  ])('ignores %s', (_, source) => {
    expect(commentLines(source)).toEqual([]);
  });

  it('allows a biome-ignore block comment inside JSX', () => {
    const source = [
      'export const link = (',
      '  <a>',
      '    {/* biome-ignore lint/a11y/useValidAnchor: fixture */}',
      '  </a>',
      ');',
      '',
    ].join('\n');

    expect(commentLines(source, 'src/link.tsx')).toEqual([]);
  });

  it('ignores slashes in JSX text and attributes but flags JSX comments', () => {
    const source = [
      'export const link = (',
      '  <a href="https://example.test/path">',
      '    // not a comment',
      '    {/* a real comment */}',
      '  </a>',
      ');',
      '',
    ].join('\n');

    expect(commentLines(source, 'src/link.tsx')).toEqual(['src/link.tsx:4']);
  });
});

describe('isCommentCheckedPath', () => {
  it.each([
    ['src/domain/value-objects/transaction-output.ts', true],
    ['tests/lifecycle/reconcile.test.ts', true],
    ['scripts/check-conventions.ts', true],
    ['scripts/tool.mjs', true],
    ['src/presentation/view.tsx', true],
    ['src/node_modules/package/index.ts', false],
    ['scripts/dist/bundle.js', false],
    ['src/support/countries.generated.ts', false],
    ['dist/index.js', false],
    ['vitest.config.ts', false],
    ['docs/01-usage.md', false],
  ])('%s -> %s', (path, expected) => {
    expect(isCommentCheckedPath(path)).toBe(expected);
  });
});
