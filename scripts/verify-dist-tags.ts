import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { REGISTRY_POLLING_DEFAULTS, verifyDistTags } from './dist-tags/verify.ts';

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
  name: string;
  version: string;
};
const distTag = process.env.DIST_TAG ?? '';

if (distTag === '') {
  process.stderr.write('::error::DIST_TAG is not set.\n');
  process.exit(1);
}

const problems = await verifyDistTags(
  { packageName: manifest.name, version: manifest.version, distTag },
  {
    readDistTags: () =>
      execFileSync('npm', ['view', manifest.name, 'dist-tags', '--json', '--prefer-online'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: REGISTRY_POLLING_DEFAULTS.readTimeoutMilliseconds,
      }),
    wait: async (milliseconds) => {
      process.stdout.write(`Waiting ${milliseconds / 1000}s for the registry to propagate.\n`);
      await setTimeout(milliseconds);
    },
    attempts: Number(process.env.DIST_TAG_ATTEMPTS ?? REGISTRY_POLLING_DEFAULTS.attempts),
    delayMilliseconds: Number(
      process.env.DIST_TAG_DELAY_MS ?? REGISTRY_POLLING_DEFAULTS.delayMilliseconds,
    ),
  },
);

if (problems.length > 0) {
  process.stderr.write(`${problems.map((problem) => `::error::${problem}`).join('\n')}\n`);
  process.exit(1);
}

process.stdout.write(`dist-tags of ${manifest.name} are consistent with ${manifest.version}.\n`);
