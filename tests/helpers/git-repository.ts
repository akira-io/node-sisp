import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const isolatedEnvironment: NodeJS.ProcessEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);

export class GitRepository {
  readonly path = mkdtempSync(join(tmpdir(), 'sisp-conventions-'));

  constructor() {
    this.git('init', '--quiet', '--initial-branch=main');
    copyFileSync('cliff.toml', join(this.path, 'cliff.toml'));
  }

  git(...args: string[]): string {
    return execFileSync(
      'git',
      ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args],
      {
        cwd: this.path,
        encoding: 'utf8',
        env: {
          ...isolatedEnvironment,
          GIT_AUTHOR_NAME: 'Contributor',
          GIT_AUTHOR_EMAIL: 'contributor@example.test',
          GIT_COMMITTER_NAME: 'Contributor',
          GIT_COMMITTER_EMAIL: 'contributor@example.test',
        },
      },
    ).trim();
  }

  writeFile(path: string, contents: string | Buffer): void {
    const absolutePath = join(this.path, path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, contents);
  }

  commitFiles(message: string, files: Record<string, string | Buffer>): void {
    for (const [path, contents] of Object.entries(files)) {
      this.writeFile(path, contents);
    }

    this.git('add', '--all');
    this.git('commit', '--quiet', '--message', message);
  }

  remove(): void {
    rmSync(this.path, { recursive: true, force: true });
  }
}
