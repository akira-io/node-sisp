import type { Finding } from './finding.ts';
import { isGeneratedPath } from './generated.ts';

export function findUntestedSourceChanges(changedPaths: readonly string[]): Finding[] {
  const changesSource = changedPaths.some(
    (path) => path.startsWith('src/') && !isGeneratedPath(path),
  );
  const changesTests = changedPaths.some((path) => path.startsWith('tests/'));

  if (!changesSource || changesTests) {
    return [];
  }

  return [{ location: 'changed files', message: 'src/ changes without any change under tests/' }];
}
