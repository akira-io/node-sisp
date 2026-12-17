import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  releasePullRequestLiteralEnvironment,
  releasePullRequestScript,
} from '../helpers/release-workflow-step';

const workflow = readFileSync('.github/workflows/release.yml', 'utf8');

function jobBlock(job: string): string {
  const start = workflow.indexOf(`\n  ${job}:\n`);
  const next = workflow.slice(start + 1).search(/\n {2}[a-z-]+:\n/);

  return next === -1 ? workflow.slice(start) : workflow.slice(start, start + 1 + next);
}

describe('release workflow', () => {
  it('gives each job only the permissions it uses', () => {
    expect(workflow).toMatch(/^permissions: \{\}$/m);
    expect(jobBlock('release')).toMatch(/ {4}permissions:\n {6}contents: write\n {4}steps:/);
    expect(jobBlock('changelog')).toMatch(
      / {4}permissions:\n {6}contents: write\n {6}pull-requests: write\n {4}steps:/,
    );
    expect(workflow.match(/persist-credentials: false/g)).toHaveLength(2);
  });

  it('publishes the GitHub Release without waiting for the changelog job', () => {
    expect(jobBlock('release')).toContain('- name: Create GitHub Release');
    expect(jobBlock('release')).toContain('- name: Send GitHub Release to Discord');
    expect(workflow).not.toMatch(/^\s+needs:/m);
  });

  it('pushes only to the release branch and never hides a failure', () => {
    const script = releasePullRequestScript();
    const pushes = script.split('\n').filter((line) => /(^|\s)push(\s|$)/.test(line));

    expect(pushes.map((line) => line.trim())).toEqual([
      `git push --quiet origin "HEAD:refs/heads/$\{RELEASE_BRANCH}"`,
    ]);
    expect(script).not.toMatch(/--force|\s\+HEAD|\|\| true/);
  });

  it('authenticates the push for this step only and masks the credential', () => {
    const script = releasePullRequestScript();

    expect(workflow).toMatch(/- name: Open release pull request\n {8}shell: bash\n/);
    expect(script).toContain('export GIT_CONFIG_COUNT=1');
    expect(script).toContain('export GIT_CONFIG_KEY_0="http.https://github.com/.extraheader"');
    expect(script).toContain(
      'export GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $' + '{BASIC_CREDENTIAL}"',
    );
    expect(script).toContain('echo "::add-mask::$' + '{BASIC_CREDENTIAL}"');
  });

  it('runs the step with the owner and release label the workflow declares', () => {
    expect(releasePullRequestLiteralEnvironment()).toEqual({
      OWNER: 'kidiatoliny',
      RELEASE_LABEL: 'release',
    });
  });
});
