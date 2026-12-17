import type { Finding } from './finding.ts';

export interface Commit {
  sha: string;
  message: string;
}

export function conventionalTypes(cliffConfiguration: string): string[] {
  const types = [...cliffConfiguration.matchAll(/message\s*=\s*"\^([a-z]+)"/g)].flatMap(
    ([, type]) => (type === undefined ? [] : [type]),
  );

  return [...new Set(types)];
}

export function checkCommitHeader(commit: Commit, types: readonly string[]): Finding[] {
  const header = commit.message.split('\n', 1)[0] ?? '';
  const conventionalHeader = new RegExp(`^(?:${types.join('|')})(?:\\([\\w./-]+\\))?!?: \\S`);

  if (conventionalHeader.test(header)) {
    return [];
  }

  return [
    {
      location: `commit ${commit.sha.slice(0, 7)}`,
      message: `"${header}" is not a Conventional Commit header (type(scope)!: subject, type one of ${types.join(', ')})`,
    },
  ];
}
