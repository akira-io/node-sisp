import { describe, expect, it } from 'vitest';
import { type PublishedRelease, verifyDistTags } from '../../scripts/dist-tags/verify';
import { compareVersions } from '../../scripts/dist-tags/versions';

const PACKAGE = '@akira-io/sisp';

function release(version: string, distTag: string): PublishedRelease {
  return { packageName: PACKAGE, version, distTag };
}

function registryAnswering(...responses: string[]) {
  const waits: number[] = [];
  let reads = 0;

  return {
    waits,
    reads: () => reads,
    polling: {
      readDistTags: () => {
        const response = responses[Math.min(reads, responses.length - 1)] ?? '';
        reads++;

        return response;
      },
      wait: async (milliseconds: number) => {
        waits.push(milliseconds);
      },
      attempts: 4,
      delayMilliseconds: 15_000,
    },
  };
}

describe('verifyDistTags', () => {
  it('passes when latest is the only dist-tag and points at the published prerelease', async () => {
    const registry = registryAnswering('{"latest":"1.0.0-beta.8"}');

    await expect(
      verifyDistTags(release('1.0.0-beta.8', 'latest'), registry.polling),
    ).resolves.toEqual([]);
    expect(registry.waits).toEqual([]);
  });

  it('fails with the removal command when beta is left behind latest before 1.0', async () => {
    const registry = registryAnswering('{"latest":"1.0.0-beta.8","beta":"1.0.0-beta.5"}');

    await expect(
      verifyDistTags(release('1.0.0-beta.8', 'latest'), registry.polling),
    ).resolves.toEqual([
      'dist-tag "beta" points at 1.0.0-beta.5, older than latest 1.0.0-beta.8, and no stable version is published yet, so prereleases publish to latest only. Remove it: npm dist-tag rm @akira-io/sisp beta',
    ]);
    expect(registry.waits).toHaveLength(3);
  });

  it('passes once the registry stops serving a beta that was just removed', async () => {
    const registry = registryAnswering(
      '{"latest":"1.0.0-beta.8","beta":"1.0.0-beta.5"}',
      '{"latest":"1.0.0-beta.8"}',
    );

    await expect(
      verifyDistTags(release('1.0.0-beta.8', 'latest'), registry.polling),
    ).resolves.toEqual([]);
    expect(registry.waits).toEqual([15_000]);
  });

  it('accepts a prerelease tag ahead of latest before 1.0', async () => {
    const registry = registryAnswering('{"latest":"1.0.0-beta.8","next":"1.0.0-beta.9"}');

    await expect(
      verifyDistTags(release('1.0.0-beta.8', 'latest'), registry.polling),
    ).resolves.toEqual([]);
  });

  it('accepts a prerelease tag that matches latest before 1.0', async () => {
    const registry = registryAnswering('{"latest":"1.0.0-beta.7","beta":"1.0.0-beta.7"}');

    await expect(
      verifyDistTags(release('1.0.0-beta.7', 'latest'), registry.polling),
    ).resolves.toEqual([]);
  });

  it('accepts beta ahead of a stable latest after 1.0', async () => {
    const registry = registryAnswering('{"latest":"1.0.0","beta":"1.1.0-beta.1"}');

    await expect(
      verifyDistTags(release('1.1.0-beta.1', 'beta'), registry.polling),
    ).resolves.toEqual([]);
  });

  it('accepts an older beta once a stable version is on latest', async () => {
    const registry = registryAnswering('{"latest":"1.1.0","beta":"1.1.0-beta.3"}');

    await expect(verifyDistTags(release('1.1.0', 'latest'), registry.polling)).resolves.toEqual([]);
  });

  it('waits for the registry to propagate the published version', async () => {
    const registry = registryAnswering(
      '{"latest":"1.0.0-beta.7"}',
      '{"latest":"1.0.0-beta.7"}',
      '{"latest":"1.0.0-beta.8"}',
    );

    await expect(
      verifyDistTags(release('1.0.0-beta.8', 'latest'), registry.polling),
    ).resolves.toEqual([]);
    expect(registry.reads()).toBe(3);
    expect(registry.waits).toEqual([15_000, 15_000]);
  });

  it('accepts a release another publication already superseded, without moving latest back', async () => {
    const registry = registryAnswering('{"latest":"1.0.0-beta.9"}');

    await expect(
      verifyDistTags(release('1.0.0-beta.8', 'latest'), registry.polling),
    ).resolves.toEqual([]);
    expect(registry.waits).toEqual([]);
  });

  it('accepts a rerun of a prerelease that a stable latest superseded', async () => {
    const registry = registryAnswering('{"latest":"1.0.0"}');

    await expect(
      verifyDistTags(release('1.0.0-beta.8', 'beta'), registry.polling),
    ).resolves.toEqual([]);
    expect(registry.waits).toEqual([]);
  });

  it('still reports a stale beta when this release was superseded', async () => {
    const registry = registryAnswering('{"latest":"1.0.0-beta.9","beta":"1.0.0-beta.5"}');

    const problems = await verifyDistTags(release('1.0.0-beta.8', 'latest'), registry.polling);

    expect(problems).toEqual([expect.stringMatching(/npm dist-tag rm @akira-io\/sisp beta$/)]);
  });

  it('fails with the command that points the tag at the release once the retries run out', async () => {
    const registry = registryAnswering('{"latest":"1.0.0","beta":"1.1.0-beta.1"}');

    await expect(
      verifyDistTags(release('1.1.0-beta.2', 'beta'), registry.polling),
    ).resolves.toEqual([
      'dist-tag "beta" points at 1.1.0-beta.1, not at the published 1.1.0-beta.2. Point it at the release: npm dist-tag add @akira-io/sisp@1.1.0-beta.2 beta',
    ]);
    expect(registry.reads()).toBe(4);
    expect(registry.waits).toHaveLength(3);
  });

  it('reports a dist-tag the registry does not have at all', async () => {
    const registry = registryAnswering('{"latest":"1.0.0"}');

    await expect(verifyDistTags(release('1.1.0-rc.1', 'rc'), registry.polling)).resolves.toEqual([
      'dist-tag "rc" points at nothing, not at the published 1.1.0-rc.1. Point it at the release: npm dist-tag add @akira-io/sisp@1.1.0-rc.1 rc',
    ]);
  });

  it.each([
    ['malformed JSON', '<html>502 Bad Gateway</html>'],
    ['an array', '["latest"]'],
    ['a non-version value', '{"latest":"1.0.0-beta.8","beta":{"version":"1.0.0"}}'],
    ['a non-version string', '{"latest":"1.0.0-beta.8","beta":"next"}'],
    ['no latest tag', '{"beta":"1.0.0-beta.8"}'],
  ])('fails on an invalid registry response: %s', async (_case, response) => {
    const registry = registryAnswering(response);

    const problems = await verifyDistTags(release('1.0.0-beta.8', 'latest'), registry.polling);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^the registry returned no valid dist-tags for @akira-io\/sisp \(/);
    expect(problems[0]).toMatch(/Inspect them: npm view @akira-io\/sisp dist-tags --json$/);
    expect(registry.reads()).toBe(4);
  });

  it('retries when reading the registry throws and recovers', async () => {
    let reads = 0;
    const problems = await verifyDistTags(release('1.0.0-beta.8', 'latest'), {
      readDistTags: () => {
        reads++;

        if (reads === 1) {
          throw new Error('npm error code E503');
        }

        return '{"latest":"1.0.0-beta.8"}';
      },
      wait: async () => {},
      attempts: 3,
      delayMilliseconds: 0,
    });

    expect(problems).toEqual([]);
    expect(reads).toBe(2);
  });

  it('refuses to run without at least one attempt', async () => {
    const registry = registryAnswering('{"latest":"1.0.0-beta.8"}');

    await expect(
      verifyDistTags(release('1.0.0-beta.8', 'latest'), { ...registry.polling, attempts: 0 }),
    ).rejects.toThrow('attempts must be a positive integer, got 0');
  });
});

describe('compareVersions', () => {
  it.each([
    ['1.0.0-beta.5', '1.0.0-beta.10', -1],
    ['1.0.0-beta.10', '1.0.0-beta.9', 1],
    ['1.0.0-beta', '1.0.0-beta.1', -1],
    ['1.0.0-alpha.1', '1.0.0-beta.1', -1],
    ['1.0.0-1', '1.0.0-beta', -1],
    ['1.0.0-rc.1', '1.0.0', -1],
    ['1.0.0', '1.0.0+build.1', 0],
    ['2.0.0', '1.10.0', 1],
    ['1.0.0-beta.7', '1.0.0-beta.7', 0],
  ])('orders %s against %s as %i', (left, right, order) => {
    expect(compareVersions(left, right)).toBe(order);
  });

  it('rejects a value that is not a semantic version', () => {
    expect(() => compareVersions('latest', '1.0.0')).toThrow('not a semantic version');
  });
});
