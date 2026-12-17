import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isolatedEnvironment } from './git-repository';
import {
  GH_STUB,
  releasePullRequestLiteralEnvironment,
  releasePullRequestScript,
} from './release-workflow-step';

export const RELEASE_TAG = 'v1.0.0-beta.7';
export const RELEASE_BRANCH = `release/${RELEASE_TAG}`;
export const TAG_AUTHOR = { name: 'Release Author', email: 'release-author@example.test' };
export const MAIN_AUTHOR = { name: 'Main Contributor', email: 'main-contributor@example.test' };
export const GENERATED_CHANGELOG = '# Changelog\n\n## [1.0.0-beta.7]\n\n- Refunds.\n';

export function packageManifest(version: string, description: string): string {
  return `${JSON.stringify({ name: '@akira-io/sisp', version, description }, null, 2)}\n`;
}

function packageLock(version: string): string {
  const root = { name: '@akira-io/sisp', version };
  const lock = { ...root, lockfileVersion: 3, requires: true, packages: { '': root } };

  return `${JSON.stringify(lock, null, 2)}\n`;
}

export interface GhStub {
  openPullRequestHead?: string;
  pullRequestState?: 'open' | 'closed';
  pullRequestFromFork?: boolean;
  failCreate?: boolean;
  labels?: string[];
  assignable?: string;
}

export interface StepResult {
  status: number | null;
  output: string;
  ghCalls: string[][];
}

export class ReleaseWorkflowSandbox {
  readonly path = mkdtempSync(join(tmpdir(), 'sisp-release-workflow-'));
  readonly origin = join(this.path, 'origin.git');
  readonly checkout = join(this.path, 'checkout');
  private readonly bin = join(this.path, 'bin');
  private readonly calls = join(this.path, 'gh-calls');

  constructor() {
    this.git(this.path, 'init', '--quiet', '--bare', '--initial-branch=main', this.origin);
    this.onScratchClone('main', (scratch) => {
      this.writeFiles(scratch, {
        'CHANGELOG.md': '# Changelog\n',
        'package.json': packageManifest('1.0.0-beta.6', 'SISP client'),
        'package-lock.json': packageLock('1.0.0-beta.6'),
        'README.md': 'node-sisp\n',
      });
      this.git(scratch, 'add', '--all');
      this.git(scratch, 'commit', '--quiet', '--message', 'feat(payments): refunds');
      this.git(scratch, 'tag', '--annotate', RELEASE_TAG, '--message', RELEASE_TAG);
      this.git(scratch, 'push', '--quiet', 'origin', 'main', RELEASE_TAG);
    });
    this.commitOnRemote('main', 'docs(readme): describe refunds', {
      'CHANGELOG.md': '# Changelog\n\nAll notable changes.\n',
      'README.md': 'node-sisp refunds\n',
      'package.json': packageManifest('1.0.0-beta.6', 'SISP payment client'),
    });
    mkdirSync(this.bin);
    writeFileSync(join(this.bin, 'gh'), GH_STUB);
    chmodSync(join(this.bin, 'gh'), 0o755);
    this.freshCheckout();
  }

  freshCheckout(): void {
    rmSync(this.checkout, { recursive: true, force: true });
    this.git(this.path, 'clone', '--quiet', this.origin, this.checkout);
    this.git(this.checkout, 'checkout', '--quiet', '--detach', RELEASE_TAG);
    writeFileSync(join(this.checkout, 'release-notes.md'), 'notes\n');
  }

  generateChangelog(): void {
    writeFileSync(join(this.checkout, 'CHANGELOG.md'), GENERATED_CHANGELOG);
  }

  commitOnRemote(branch: string, message: string, files: Record<string, string | null>): void {
    this.onScratchClone(branch, (scratch) => {
      this.writeFiles(scratch, files);
      this.git(scratch, 'add', '--all');
      this.git(
        scratch,
        'commit',
        '--quiet',
        '--message',
        message,
        `--author=${MAIN_AUTHOR.name} <${MAIN_AUTHOR.email}>`,
      );
      this.git(scratch, 'push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`);
    });
  }

  replaceRemoteBranch(branch: string, message: string, files: Record<string, string | null>): void {
    this.onScratchClone('main', (scratch) => {
      this.writeFiles(scratch, files);
      this.git(scratch, 'add', '--all');
      this.git(scratch, 'commit', '--quiet', '--message', message);
      this.git(scratch, 'push', '--quiet', '--force', 'origin', `HEAD:refs/heads/${branch}`);
    });
  }

  tagMain(tag: string): void {
    this.onScratchClone('main', (scratch) => {
      this.git(scratch, 'tag', '--annotate', tag, '--message', tag);
      this.git(scratch, 'push', '--quiet', 'origin', tag);
    });
  }

  mergeReleaseBranchIntoMain(): void {
    this.onScratchClone('main', (scratch) => {
      this.git(scratch, 'merge', '--quiet', '--ff-only', `origin/${RELEASE_BRANCH}`);
      this.git(scratch, 'push', '--quiet', 'origin', 'main', `:refs/heads/${RELEASE_BRANCH}`);
    });
  }

  rejectPushes(): void {
    const hook = join(this.origin, 'hooks', 'pre-receive');
    writeFileSync(hook, '#!/bin/sh\necho "push declined by ruleset" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
  }

  runStep(stub: GhStub = {}, tagAuthor = 'kidiatoliny'): StepResult {
    writeFileSync(this.calls, '');
    const script = releasePullRequestScript();
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      cwd: this.checkout,
      encoding: 'utf8',
      env: {
        ...this.gitEnvironment(),
        PATH: `${this.bin}:${process.env.PATH ?? ''}`,
        GITHUB_REF_NAME: RELEASE_TAG,
        GITHUB_REPOSITORY: 'akira-io/node-sisp',
        GH_TOKEN: 'token',
        DEFAULT_BRANCH: 'main',
        TAG_AUTHOR: tagAuthor,
        ...releasePullRequestLiteralEnvironment(),
        GH_STUB_CALLS: this.calls,
        GH_STUB_PR_STATE: stub.pullRequestState ?? 'open',
        GH_STUB_PR_FROM_FORK: String(stub.pullRequestFromFork ?? false),
        GH_STUB_FAIL_CREATE: stub.failCreate === true ? '1' : '',
        GH_STUB_OPEN_PR_HEAD: stub.openPullRequestHead ?? '',
        GH_STUB_LABELS: (stub.labels ?? ['bug']).join('\n'),
        GH_STUB_ASSIGNABLE: stub.assignable ?? tagAuthor,
      },
    });

    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
      ghCalls: readFileSync(this.calls, 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as string[]),
    };
  }

  remoteGit(...args: string[]): string {
    return this.git(this.origin, ...args);
  }

  checkoutGit(...args: string[]): string {
    return this.git(this.checkout, ...args);
  }

  remove(): void {
    rmSync(this.path, { recursive: true, force: true });
  }

  private onScratchClone(branch: string, work: (scratch: string) => void): void {
    const scratch = join(this.path, 'scratch');
    this.git(this.path, 'clone', '--quiet', this.origin, scratch);

    if (this.git(scratch, 'branch', '--remotes', '--list', `origin/${branch}`) !== '') {
      this.git(scratch, 'switch', '--quiet', branch);
    }

    try {
      work(scratch);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }

  private writeFiles(directory: string, files: Record<string, string | null>): void {
    for (const [path, contents] of Object.entries(files)) {
      if (contents === null) {
        rmSync(join(directory, path));
        continue;
      }

      mkdirSync(dirname(join(directory, path)), { recursive: true });
      writeFileSync(join(directory, path), contents);
    }
  }

  private git(cwd: string, ...args: string[]): string {
    const identity = ['-c', `user.name=${TAG_AUTHOR.name}`, '-c', `user.email=${TAG_AUTHOR.email}`];
    const result = spawnSync('git', [...identity, ...args], {
      cwd,
      encoding: 'utf8',
      env: this.gitEnvironment(),
    });

    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    }

    return result.stdout.trim();
  }

  private gitEnvironment(): NodeJS.ProcessEnv {
    return { ...isolatedEnvironment, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  }
}
