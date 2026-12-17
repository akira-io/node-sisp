const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const NUMERIC_IDENTIFIER = /^\d+$/;

interface ParsedVersion {
  core: [number, number, number];
  prerelease: string[];
}

function parseVersion(version: string): ParsedVersion | undefined {
  const match = SEMVER.exec(version);

  if (match === null) {
    return undefined;
  }

  const [, major, minor, patch, prerelease] = match;

  return {
    core: [Number(major), Number(minor), Number(patch)],
    prerelease: prerelease === undefined ? [] : prerelease.split('.'),
  };
}

function compareIdentifiers(left: string, right: string): number {
  const leftIsNumeric = NUMERIC_IDENTIFIER.test(left);
  const rightIsNumeric = NUMERIC_IDENTIFIER.test(right);

  if (leftIsNumeric && rightIsNumeric) {
    return Math.sign(Number(left) - Number(right));
  }

  if (leftIsNumeric !== rightIsNumeric) {
    return leftIsNumeric ? -1 : 1;
  }

  return Number(left > right) - Number(left < right);
}

function comparePrereleases(left: string[], right: string[]): number {
  if (left.length === 0 || right.length === 0) {
    return Math.sign(right.length - left.length);
  }

  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const order = compareIdentifiers(left[index] ?? '', right[index] ?? '');

    if (order !== 0) {
      return order;
    }
  }

  return Math.sign(left.length - right.length);
}

export function isVersion(version: string): boolean {
  return parseVersion(version) !== undefined;
}

export function isPrerelease(version: string): boolean {
  return (parseVersion(version)?.prerelease.length ?? 0) > 0;
}

export function compareVersions(left: string, right: string): number {
  const parsedLeft = parseVersion(left);
  const parsedRight = parseVersion(right);

  if (parsedLeft === undefined || parsedRight === undefined) {
    throw new Error(`cannot compare "${left}" with "${right}": not a semantic version`);
  }

  for (let index = 0; index < 3; index++) {
    const order = Math.sign((parsedLeft.core[index] ?? 0) - (parsedRight.core[index] ?? 0));

    if (order !== 0) {
      return order;
    }
  }

  return comparePrereleases(parsedLeft.prerelease, parsedRight.prerelease);
}
