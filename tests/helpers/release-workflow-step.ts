import { readFileSync } from 'node:fs';

const STEP_NAME = 'Open release pull request';

export const GH_STUB = `#!/bin/bash
jq -cn '$ARGS.positional' --args -- "$@" >> "$GH_STUB_CALLS"
option() {
  local name=$1
  shift
  while [ $# -gt 0 ]; do
    if [ "$1" = "$name" ]; then
      printf '%s' "$2"
      return
    fi
    shift
  done
}
case "$1 $2" in
  "pr list")
    PULL_REQUESTS='[]'
    if [ -n "\${GH_STUB_OPEN_PR_HEAD:-}" ] && [ "$(option --head "$@")" = "$GH_STUB_OPEN_PR_HEAD" ] \\
      && [ "$(option --base "$@")" = main ] && [ "$(option --state "$@")" = "\${GH_STUB_PR_STATE:-open}" ]; then
      PULL_REQUESTS="[{\\"url\\":\\"https://github.com/akira-io/node-sisp/pull/9\\",\\"isCrossRepository\\":\${GH_STUB_PR_FROM_FORK:-false}}]"
    fi
    printf '%s' "$PULL_REQUESTS" | jq -r "$(option --jq "$@")"
    exit 0;;
  "label list")
    printf '%s\\n' "\${GH_STUB_LABELS:-bug}" | jq -R '{name: .}' | jq -s . | jq -r "$(option --jq "$@")"
    exit 0;;
  "pr create")
    if [ -n "\${GH_STUB_FAIL_CREATE:-}" ]; then
      echo "pull request create failed: Resource not accessible by integration" >&2
      exit 1
    fi
    echo "https://github.com/akira-io/node-sisp/pull/10"
    exit 0;;
  "api repos/akira-io/node-sisp/assignees/\${GH_STUB_ASSIGNABLE:-}") exit 0;;
esac
echo "gh: Not Found (HTTP 404)" >&2
exit 1
`;

const WORKFLOW_PATH = '.github/workflows/release.yml';

function stepKeyBlock(key: string): string[] {
  const lines = readFileSync(WORKFLOW_PATH, 'utf8').split('\n');
  const stepIndex = lines.findIndex((line) => line.trim() === `- name: ${STEP_NAME}`);
  const keyIndex = lines.findIndex(
    (line, index) => index > stepIndex && line.trim().startsWith(`${key}:`),
  );

  if (stepIndex === -1 || keyIndex === -1) {
    throw new Error(`step "${STEP_NAME}" has no ${key} block in ${WORKFLOW_PATH}`);
  }

  const keyIndent = indentation(lines[keyIndex] ?? '');
  const block: string[] = [];

  for (const line of lines.slice(keyIndex + 1)) {
    if (line.trim() !== '' && indentation(line) <= keyIndent) {
      break;
    }

    block.push(line);
  }

  const blockIndent = Math.min(...block.filter((line) => line.trim() !== '').map(indentation));

  return block.map((line) => line.slice(blockIndent));
}

export function releasePullRequestScript(): string {
  return `${stepKeyBlock('run').join('\n')}\n`;
}

export function releasePullRequestLiteralEnvironment(): Record<string, string> {
  return Object.fromEntries(
    stepKeyBlock('env')
      .map((line) => line.split(/:\s+/, 2))
      .filter(([, value]) => value !== undefined && !value.startsWith('${{')),
  );
}

function indentation(line: string): number {
  return line.length - line.trimStart().length;
}
