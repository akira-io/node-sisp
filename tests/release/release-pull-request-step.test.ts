import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findUntestedSourceChanges } from '../../scripts/conventions/changed-paths';
import { checkCommitHeader, conventionalTypes } from '../../scripts/conventions/commit-messages';
import { checkPullRequestText } from '../../scripts/conventions/run';
import {
  GENERATED_CHANGELOG,
  packageManifest,
  RELEASE_BRANCH,
  RELEASE_TAG,
  ReleaseWorkflowSandbox,
  TAG_AUTHOR,
} from '../helpers/release-workflow';

const RELEASE_FILES = ['CHANGELOG.md', 'package-lock.json', 'package.json'];

let sandbox: ReleaseWorkflowSandbox;

function pullRequestCreation(calls: string[][]): string[] | undefined {
  return calls.find(([command, subcommand]) => command === 'pr' && subcommand === 'create');
}

function optionValue(call: string[] | undefined, option: string): string | undefined {
  const index = call?.indexOf(option) ?? -1;

  return index === -1 ? undefined : call?.[index + 1];
}

function releaseOnce(): void {
  sandbox.generateChangelog();
  expect(sandbox.runStep().status).toBe(0);
  sandbox.freshCheckout();
  sandbox.generateChangelog();
}

function releaseBranchChangedPaths(): string[] {
  return sandbox.remoteGit('diff', '--name-only', `main...${RELEASE_BRANCH}`).split('\n');
}

function releaseBranchFiles(): Record<string, string> {
  return Object.fromEntries(
    ['CHANGELOG.md', 'package.json', 'package-lock.json'].map((path) => [
      path,
      `${sandbox.remoteGit('show', `${RELEASE_BRANCH}:${path}`)}\n`,
    ]),
  );
}

beforeEach(() => {
  sandbox = new ReleaseWorkflowSandbox();
});

afterEach(() => {
  sandbox.remove();
});

describe('release pull request step', { timeout: 30_000 }, () => {
  it('commits the release files on a branch cut from main and opens a pull request', () => {
    sandbox.generateChangelog();

    const result = sandbox.runStep();
    const creation = pullRequestCreation(result.ghCalls);
    const subject = sandbox.remoteGit('log', '-1', '--format=%s', RELEASE_BRANCH);
    const changedPaths = releaseBranchChangedPaths();
    const manifest = JSON.parse(sandbox.remoteGit('show', `${RELEASE_BRANCH}:package.json`));
    const lock = JSON.parse(sandbox.remoteGit('show', `${RELEASE_BRANCH}:package-lock.json`));

    expect(result.status, result.output).toBe(0);
    expect(sandbox.checkoutGit('branch', '--list', RELEASE_BRANCH, '--format=%(upstream)')).toBe(
      '',
    );
    expect(sandbox.remoteGit('rev-parse', `${RELEASE_BRANCH}~1`)).toBe(
      sandbox.remoteGit('rev-parse', 'main'),
    );
    expect(subject).toBe(`chore(changelog): ${RELEASE_TAG}`);
    expect(sandbox.remoteGit('log', '-1', '--format=%an <%ae>', RELEASE_BRANCH)).toBe(
      `${TAG_AUTHOR.name} <${TAG_AUTHOR.email}>`,
    );
    expect(changedPaths).toEqual(RELEASE_FILES);
    expect(sandbox.remoteGit('show', `${RELEASE_BRANCH}:CHANGELOG.md`)).toBe(
      GENERATED_CHANGELOG.trim(),
    );
    expect(manifest).toMatchObject({ version: '1.0.0-beta.7', description: 'SISP payment client' });
    expect(lock.packages[''].version).toBe('1.0.0-beta.7');
    expect(optionValue(creation, '--base')).toBe('main');
    expect(optionValue(creation, '--head')).toBe(RELEASE_BRANCH);
    expect(optionValue(creation, '--title')).toBe(subject);
    expect(optionValue(creation, '--assignee')).toBe('kidiatoliny');
    expect(creation).not.toContain('--label');
  });

  it('produces a pull request the conventions check accepts', () => {
    sandbox.generateChangelog();

    const creation = pullRequestCreation(sandbox.runStep().ghCalls);

    const types = conventionalTypes(readFileSync('cliff.toml', 'utf8'));
    const message = sandbox.remoteGit('log', '-1', '--format=%B', RELEASE_BRANCH);
    const changedPaths = releaseBranchChangedPaths();

    expect(checkCommitHeader({ sha: '0000000', message }, types)).toEqual([]);
    expect(findUntestedSourceChanges(changedPaths)).toEqual([]);
    expect(
      checkPullRequestText(optionValue(creation, '--title'), optionValue(creation, '--body')),
    ).toEqual([]);
  });

  it('assigns the tag author and adds the release label when the repository has it', () => {
    sandbox.generateChangelog();

    const result = sandbox.runStep(
      { labels: ['bug', 'release'], assignable: 'liedsonc' },
      'liedsonc',
    );
    const creation = pullRequestCreation(result.ghCalls);

    expect(result.status, result.output).toBe(0);
    expect(optionValue(creation, '--assignee')).toBe('liedsonc');
    expect(optionValue(creation, '--label')).toBe('release');
  });

  it('ignores labels that only resemble the release label', () => {
    sandbox.generateChangelog();

    const result = sandbox.runStep({ labels: ['pre-release', 'released'] });

    expect(result.status, result.output).toBe(0);
    expect(pullRequestCreation(result.ghCalls)).not.toContain('--label');
  });

  it('falls back to the owner when the tag author cannot be assigned', () => {
    sandbox.generateChangelog();

    const result = sandbox.runStep({ assignable: 'kidiatoliny' }, 'github-actions[bot]');

    expect(result.status, result.output).toBe(0);
    expect(optionValue(pullRequestCreation(result.ghCalls), '--assignee')).toBe('kidiatoliny');
  });

  it('reuses an identical release branch and its open pull request on a re-run', () => {
    releaseOnce();

    const result = sandbox.runStep({ openPullRequestHead: RELEASE_BRANCH });

    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain('Release pull request already open');
    expect(pullRequestCreation(result.ghCalls)).toBeUndefined();
  });

  it('reuses the release branch after main moves on', () => {
    releaseOnce();
    sandbox.commitOnRemote('main', 'docs(readme): mention refunds', { 'README.md': 'refunds\n' });

    const result = sandbox.runStep({ openPullRequestHead: RELEASE_BRANCH });

    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain('Release pull request already open');
  });

  it('reuses the release branch after main changes the line next to the version', () => {
    releaseOnce();
    sandbox.commitOnRemote('main', 'chore(package): describe the client', {
      'package.json': packageManifest('1.0.0-beta.6', 'SISP and Vinti4 client'),
    });

    const result = sandbox.runStep({ openPullRequestHead: RELEASE_BRANCH });

    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain('Release pull request already open');
  });

  it('opens its own pull request when the open one comes from a fork', () => {
    sandbox.generateChangelog();

    const result = sandbox.runStep({
      openPullRequestHead: RELEASE_BRANCH,
      pullRequestFromFork: true,
    });

    expect(result.status, result.output).toBe(0);
    expect(optionValue(pullRequestCreation(result.ghCalls), '--head')).toBe(RELEASE_BRANCH);
  });

  it('opens a new pull request when the earlier one was closed', () => {
    sandbox.generateChangelog();

    const result = sandbox.runStep({
      openPullRequestHead: RELEASE_BRANCH,
      pullRequestState: 'closed',
    });

    expect(result.status, result.output).toBe(0);
    expect(optionValue(pullRequestCreation(result.ghCalls), '--head')).toBe(RELEASE_BRANCH);
  });

  it('opens the pull request from an identical release branch when none is open for it', () => {
    releaseOnce();

    const result = sandbox.runStep({ openPullRequestHead: 'fix/unrelated' });

    expect(result.status, result.output).toBe(0);
    expect(optionValue(pullRequestCreation(result.ghCalls), '--head')).toBe(RELEASE_BRANCH);
  });

  it.each([
    [
      'a different changelog',
      { 'CHANGELOG.md': '# Changelog\n\n## [1.0.0-beta.7]\n\n- Forged.\n' },
    ],
    ['a different lockfile', { 'package-lock.json': '{"lockfileVersion":3,"packages":{}}\n' }],
    ['an extra file', { 'src/backdoor.ts': 'export const backdoor = true;\n' }],
    ['a deleted file', { 'README.md': null }],
  ])('fails when the release branch is one commit on main with %s', (_case, tampered) => {
    releaseOnce();
    sandbox.replaceRemoteBranch(RELEASE_BRANCH, `chore(changelog): ${RELEASE_TAG}`, {
      ...releaseBranchFiles(),
      ...tampered,
    });

    const result = sandbox.runStep();

    expect(result.status).toBe(1);
    expect(result.output).toContain('is not the commit this job builds');
    expect(pullRequestCreation(result.ghCalls)).toBeUndefined();
  });

  it('fails when the release branch carries the same files under another message', () => {
    releaseOnce();
    sandbox.replaceRemoteBranch(RELEASE_BRANCH, 'chore(changelog): anything', releaseBranchFiles());

    const result = sandbox.runStep();

    expect(result.status).toBe(1);
    expect(result.output).toContain('is not the commit this job builds');
  });

  it('fails closed when main moved and no pull request is open for the release branch', () => {
    releaseOnce();
    sandbox.commitOnRemote('main', 'docs(readme): mention refunds', { 'README.md': 'refunds\n' });

    const result = sandbox.runStep();

    expect(result.status).toBe(1);
    expect(result.output).toContain('delete it and re-run this job');
    expect(pullRequestCreation(result.ghCalls)).toBeUndefined();
  });

  it('fails the job when the push is refused', () => {
    sandbox.generateChangelog();
    sandbox.rejectPushes();

    const result = sandbox.runStep();

    expect(result.status).not.toBe(0);
    expect(result.output).toContain('push declined by ruleset');
    expect(pullRequestCreation(result.ghCalls)).toBeUndefined();
  });

  it('fails the job when the pull request cannot be created', () => {
    sandbox.generateChangelog();

    const result = sandbox.runStep({ failCreate: true });

    expect(result.status).not.toBe(0);
    expect(result.output).toContain('Resource not accessible by integration');
  });

  it('leaves main alone when a newer release tag exists', () => {
    sandbox.tagMain('v1.0.0-beta.10');
    sandbox.freshCheckout();
    sandbox.generateChangelog();

    const result = sandbox.runStep();

    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain('is not the newest release tag (v1.0.0-beta.10)');
    expect(result.ghCalls).toEqual([]);
    expect(sandbox.remoteGit('branch', '--list', RELEASE_BRANCH)).toBe('');
  });

  it('opens nothing when main already carries the release files', () => {
    releaseOnce();
    sandbox.mergeReleaseBranchIntoMain();

    const result = sandbox.runStep();

    expect(result.status, result.output).toBe(0);
    expect(result.ghCalls).toEqual([]);
    expect(sandbox.remoteGit('branch', '--list', RELEASE_BRANCH)).toBe('');
  });
});
