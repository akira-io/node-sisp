import { execFileSync } from 'node:child_process';

export function readDistTagsWithNpm(packageName: string, timeoutMilliseconds: number): string {
  return execFileSync('npm', ['view', packageName, 'dist-tags', '--json', '--prefer-online'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: timeoutMilliseconds,
  });
}
