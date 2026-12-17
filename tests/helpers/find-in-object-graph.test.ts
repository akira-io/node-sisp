import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { findInObjectGraph } from './find-in-object-graph';

const KEY = 'graph-master-key';

function nestedAt(level: number): unknown {
  let value: unknown = KEY;

  for (let index = 0; index < level; index++) {
    value = { inner: value };
  }

  return value;
}

describe('findInObjectGraph', () => {
  it('reaches as deep as util.inspect with the same depth', () => {
    expect(inspect(nestedAt(9), { depth: 8 })).toContain(KEY);
    expect(findInObjectGraph(nestedAt(9), [KEY], 8)).toBe(`root${'.inner'.repeat(9)}`);
  });

  it('stops one level past the depth, as util.inspect does', () => {
    expect(inspect(nestedAt(10), { depth: 8 })).not.toContain(KEY);
    expect(findInObjectGraph(nestedAt(10), [KEY], 8)).toBeNull();
  });

  it('finds a key kept in a data property of the prototype', () => {
    class Holder {}
    Object.defineProperty(Holder.prototype, 'kept', { value: KEY, enumerable: false });

    expect(findInObjectGraph(new Holder(), [KEY], 8)).toBe('root<prototype>.kept');
  });

  it('does not call getters', () => {
    let calls = 0;
    const holder = {};
    Object.defineProperty(holder, 'computed', {
      get: () => {
        calls++;

        return KEY;
      },
    });

    expect(findInObjectGraph(holder, [KEY], 8)).toBeNull();
    expect(calls).toBe(0);
  });
});
