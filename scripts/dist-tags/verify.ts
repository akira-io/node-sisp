import { compareVersions, isPrerelease, isVersion } from './versions.ts';

type DistTags = Record<string, string>;

export const REGISTRY_POLLING_DEFAULTS = {
  attempts: 22,
  delayMilliseconds: 15_000,
  readTimeoutMilliseconds: 15_000,
};

export interface PublishedRelease {
  packageName: string;
  version: string;
  distTag: string;
}

export interface RegistryPolling {
  readDistTags: () => string;
  wait: (milliseconds: number) => Promise<void>;
  attempts: number;
  delayMilliseconds: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseDistTags(output: string): DistTags {
  const parsed: unknown = JSON.parse(output);

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('expected a JSON object of dist-tags');
  }

  const tags: DistTags = {};

  for (const [tag, version] of Object.entries(parsed)) {
    if (typeof version !== 'string' || !isVersion(version)) {
      throw new Error(`dist-tag "${tag}" points at ${JSON.stringify(version)}`);
    }

    tags[tag] = version;
  }

  if (tags.latest === undefined) {
    throw new Error('no latest dist-tag');
  }

  return tags;
}

function findStalePrereleaseTags(packageName: string, tags: DistTags): string[] {
  const latest = tags.latest;

  if (latest === undefined || !isPrerelease(latest)) {
    return [];
  }

  return Object.entries(tags)
    .filter(([tag, version]) => tag !== 'latest' && compareVersions(version, latest) < 0)
    .map(
      ([tag, version]) =>
        `dist-tag "${tag}" points at ${version}, older than latest ${latest}, and no stable version is published yet, so prereleases publish to latest only. Remove it: npm dist-tag rm ${packageName} ${tag}`,
    );
}

function isPublishedOrSuperseded(tags: DistTags, release: PublishedRelease): boolean {
  return [tags[release.distTag], tags.latest].some(
    (taggedVersion) =>
      taggedVersion !== undefined && compareVersions(taggedVersion, release.version) >= 0,
  );
}

function findProblems(release: PublishedRelease, readDistTags: () => string): string[] {
  const { packageName, version, distTag } = release;
  let tags: DistTags;

  try {
    tags = parseDistTags(readDistTags());
  } catch (error) {
    return [
      `the registry returned no valid dist-tags for ${packageName} (${errorMessage(error)}). Inspect them: npm view ${packageName} dist-tags --json`,
    ];
  }

  if (!isPublishedOrSuperseded(tags, release)) {
    return [
      `dist-tag "${distTag}" points at ${tags[distTag] ?? 'nothing'}, not at the published ${version}. Point it at the release: npm dist-tag add ${packageName}@${version} ${distTag}`,
    ];
  }

  return findStalePrereleaseTags(packageName, tags);
}

export async function verifyDistTags(
  release: PublishedRelease,
  polling: RegistryPolling,
): Promise<string[]> {
  if (!Number.isInteger(polling.attempts) || polling.attempts < 1) {
    throw new Error(`attempts must be a positive integer, got ${polling.attempts}`);
  }

  let problems: string[] = [];

  for (let attempt = 1; attempt <= polling.attempts; attempt++) {
    problems = findProblems(release, polling.readDistTags);

    if (problems.length === 0) {
      return problems;
    }

    if (attempt < polling.attempts) {
      await polling.wait(polling.delayMilliseconds);
    }
  }

  return problems;
}
