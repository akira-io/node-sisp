export function findInObjectGraph(
  root: unknown,
  needles: readonly string[],
  maxDepth: number,
): string | null {
  const visited = new WeakSet<object>();
  let frontier: { value: unknown; path: string }[] = [{ value: root, path: 'root' }];

  for (let depth = 0; depth <= maxDepth + 1 && frontier.length > 0; depth++) {
    const next: { value: unknown; path: string }[] = [];

    for (const { value, path } of frontier) {
      if (containsNeedle(value, needles)) {
        return path;
      }

      if ((typeof value === 'object' && value !== null) || typeof value === 'function') {
        if (!visited.has(value)) {
          visited.add(value);
          next.push(...children(value, path));
        }
      }
    }

    frontier = next;
  }

  return null;
}

function containsNeedle(value: unknown, needles: readonly string[]): boolean {
  if (typeof value === 'string') {
    return needles.some((needle) => value.includes(needle));
  }

  if (value instanceof Uint8Array) {
    const text = Buffer.from(value).toString('utf8');

    return needles.some((needle) => text.includes(needle));
  }

  return false;
}

function children(value: object, path: string): { value: unknown; path: string }[] {
  if (value instanceof Uint8Array) {
    return [];
  }

  const found: { value: unknown; path: string }[] = [];

  if (value instanceof Map) {
    for (const [key, entry] of value) {
      found.push({ value: key, path: `${path}<key>` }, { value: entry, path: `${path}<entry>` });
    }
  }

  if (value instanceof Set) {
    for (const entry of value) {
      found.push({ value: entry, path: `${path}<entry>` });
    }
  }

  found.push(...dataProperties(value, path));

  for (const prototype of ownPrototypes(value)) {
    found.push(...dataProperties(prototype, `${path}<prototype>`));
  }

  return found;
}

function dataProperties(value: object, path: string): { value: unknown; path: string }[] {
  const found: { value: unknown; path: string }[] = [];

  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);

    if (descriptor !== undefined && 'value' in descriptor) {
      found.push({ value: descriptor.value, path: `${path}.${String(key)}` });
    }
  }

  return found;
}

const BUILT_IN_PROTOTYPES: readonly object[] = [Object.prototype, Function.prototype];

function ownPrototypes(value: object): object[] {
  const prototypes: object[] = [];

  for (
    let prototype = Object.getPrototypeOf(value);
    prototype !== null && !BUILT_IN_PROTOTYPES.includes(prototype);
    prototype = Object.getPrototypeOf(prototype)
  ) {
    prototypes.push(prototype);
  }

  return prototypes;
}
