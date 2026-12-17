import type { Finding } from './finding.ts';

const GENERATED_SOURCE = /\.generated\.[cm]?[jt]sx?$/;

export function findUntestedSourceChanges(changedPaths: readonly string[]): Finding[] {
  const changesSource = changedPaths.some(
    (path) => path.startsWith('src/') && !GENERATED_SOURCE.test(path),
  );
  const changesTests = changedPaths.some((path) => path.startsWith('tests/'));

  if (!changesSource || changesTests) {
    return [];
  }

  return [{ location: 'changed files', message: 'src/ changes without any change under tests/' }];
}
