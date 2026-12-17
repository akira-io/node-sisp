import { execFileSync } from 'node:child_process';
import type { Commit } from './commit-messages.ts';

const RECORD_SEPARATOR = '\x1e';

function git(args: readonly string[], cwd: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function nullSeparated(output: string): string[] {
  return output.split('\0').filter((entry) => entry.length > 0);
}

export function refExists(ref: string, cwd: string): boolean {
  try {
    git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], cwd);

    return true;
  } catch {
    return false;
  }
}

export function trackedFiles(cwd: string): string[] {
  return nullSeparated(git(['ls-files', '-z'], cwd));
}

export function changedFiles(base: string, head: string, cwd: string): string[] {
  return nullSeparated(git(['diff', '--name-only', '-z', `${base}...${head}`], cwd));
}

export function commitsInRange(base: string, head: string, cwd: string): Commit[] {
  const log = git(
    ['log', '--no-merges', `--format=%H%x00%B${RECORD_SEPARATOR}`, `${base}..${head}`],
    cwd,
  );

  return log.split(RECORD_SEPARATOR).flatMap((record) => {
    const [sha, message] = record.replace(/^\n/, '').split('\0');

    return sha === undefined || message === undefined ? [] : [{ sha, message: message.trim() }];
  });
}
