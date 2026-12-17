import { extname } from 'node:path';
import ts from 'typescript';
import type { Finding } from './finding.ts';
import { isGeneratedPath } from './generated.ts';

const CHECKED_DIRECTORIES = ['src/', 'tests/', 'scripts/'];
const CHECKED_EXTENSION = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const BUILD_OUTPUT = /(?:^|\/)(?:dist|node_modules)\//;
const ALLOWED_COMMENT =
  /^(?:\/\/\/\s*<reference\s|\/[/*]\s*(?:TODO:|FIXME:|biome-ignore\b|@ts-expect-error\b|@ts-ignore\b|v8 ignore (?:next|start|stop|if|else|file)\b))/;

const SCRIPT_KINDS: Record<string, ts.ScriptKind> = {
  '.tsx': ts.ScriptKind.TSX,
  '.jsx': ts.ScriptKind.JSX,
  '.js': ts.ScriptKind.JS,
  '.mjs': ts.ScriptKind.JS,
  '.cjs': ts.ScriptKind.JS,
};

export function isCommentCheckedPath(path: string): boolean {
  return (
    CHECKED_DIRECTORIES.some((directory) => path.startsWith(directory)) &&
    CHECKED_EXTENSION.test(path) &&
    !isGeneratedPath(path) &&
    !BUILD_OUTPUT.test(path)
  );
}

function isSkippedNode(node: ts.Node): boolean {
  return (
    node.kind === ts.SyntaxKind.JsxText ||
    (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode)
  );
}

function commentRanges(source: ts.SourceFile): ts.CommentRange[] {
  const rangesByStart = new Map<number, ts.CommentRange>();

  const visit = (node: ts.Node): void => {
    if (isSkippedNode(node)) {
      return;
    }

    const children = node.getChildren(source);

    if (children.length > 0) {
      children.forEach(visit);

      return;
    }

    const triviaStart = node.getFullStart();
    const ranges = [
      ...(ts.getTrailingCommentRanges(source.text, triviaStart) ?? []),
      ...(ts.getLeadingCommentRanges(source.text, triviaStart) ?? []),
    ];

    for (const range of ranges) {
      rangesByStart.set(range.pos, range);
    }
  };

  visit(source);

  return [...rangesByStart.values()].sort((left, right) => left.pos - right.pos);
}

export function findDisallowedComments(path: string, text: string): Finding[] {
  const scriptKind = SCRIPT_KINDS[extname(path)] ?? ts.ScriptKind.TS;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scriptKind);

  return commentRanges(source)
    .map((range) => ({ range, comment: text.slice(range.pos, range.end) }))
    .filter(({ comment }) => !ALLOWED_COMMENT.test(comment))
    .map(({ range, comment }) => ({
      location: `${path}:${source.getLineAndCharacterOfPosition(range.pos).line + 1}`,
      message: `comment not allowed: ${comment.split('\n', 1)[0]?.slice(0, 80)}`,
    }));
}
