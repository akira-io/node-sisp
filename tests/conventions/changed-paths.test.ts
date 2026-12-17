import { describe, expect, it } from 'vitest';
import { findUntestedSourceChanges } from '../../scripts/conventions/changed-paths';

describe('findUntestedSourceChanges', () => {
  it('flags source changes without test changes', () => {
    expect(findUntestedSourceChanges(['src/domain/value-objects/transaction-output.ts'])).toEqual([
      { location: 'changed files', message: 'src/ changes without any change under tests/' },
    ]);
  });

  it.each([
    [['src/application/sisp.ts', 'tests/lifecycle/retry.test.ts']],
    [['tests/helpers/request.ts']],
    [['docs/01-usage.md', 'README.md']],
    [['src/support/countries.generated.ts']],
    [[]],
  ])('accepts %j', (paths) => {
    expect(findUntestedSourceChanges(paths)).toEqual([]);
  });
});
