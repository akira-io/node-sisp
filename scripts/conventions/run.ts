import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findUntestedSourceChanges } from './changed-paths.ts';
import { findDisallowedComments, isCommentCheckedPath } from './comments.ts';
import { checkCommitHeader, conventionalTypes } from './commit-messages.ts';
import { containsBinaryData, findEmoji } from './emoji.ts';
import type { Finding } from './finding.ts';
import { changedFiles, commitsInRange, refExists, trackedFiles } from './git.ts';

export interface ConventionsOptions {
  root: string;
  base: string;
  head: string;
  pullRequestTitle?: string;
  pullRequestBody?: string;
}

function isRegularFile(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

export function checkTree(root: string): Finding[] {
  return trackedFiles(root)
    .filter((path) => isRegularFile(join(root, path)))
    .flatMap((path) => {
      const content = readFileSync(join(root, path));

      if (containsBinaryData(content) && !isCommentCheckedPath(path)) {
        return [];
      }

      const text = content.toString('utf8');
      const comments = isCommentCheckedPath(path) ? findDisallowedComments(path, text) : [];

      return [...findEmoji(path, text), ...comments];
    });
}

export function checkRange(root: string, base: string, head: string): Finding[] {
  const missingRef = [base, head].find((ref) => !refExists(ref, root));

  if (missingRef !== undefined) {
    return [
      {
        location: 'commit range',
        message: `${missingRef} not found; fetch it or set CONVENTIONS_BASE and CONVENTIONS_HEAD`,
      },
    ];
  }

  const types = conventionalTypes(readFileSync(join(root, 'cliff.toml'), 'utf8'));
  const commitFindings = commitsInRange(base, head, root).flatMap((commit) => [
    ...checkCommitHeader(commit, types),
    ...findEmoji(`commit ${commit.sha.slice(0, 7)}`, commit.message),
  ]);

  return [...commitFindings, ...findUntestedSourceChanges(changedFiles(base, head, root))];
}

export function checkPullRequestText(title = '', body = ''): Finding[] {
  return [...findEmoji('pull request title', title), ...findEmoji('pull request body', body)];
}

export function checkConventions(options: ConventionsOptions): Finding[] {
  return [
    ...checkTree(options.root),
    ...checkRange(options.root, options.base, options.head),
    ...checkPullRequestText(options.pullRequestTitle, options.pullRequestBody),
  ];
}

export function formatFindings(findings: readonly Finding[]): string {
  return findings.map(({ location, message }) => `${location}: ${message}`).join('\n');
}
