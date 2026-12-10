function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);

  return proto === Object.prototype || proto === null;
}

/**
 * Recursively preserves existing object/array references from `prev` whenever
 * the corresponding value in `next` is deeply equal.
 *
 * Used by Zustand option and entity stores so deserializing a fresh JSON payload
 * from SignalR or an HTTP refresh does not replace references for unchanged nested
 * arrays/objects (e.g. `displayProperties`, `propertyValueScopePriority`, `covers`),
 * keeping fine-grained selectors and React.memo boundaries effective.
 */
export function structuralShare<T>(prev: T, next: T): T {
  if (Object.is(prev, next)) return prev;

  if (Array.isArray(prev) && Array.isArray(next)) {
    const length = next.length;
    let same = prev.length === length;
    const shared = new Array(length);

    for (let i = 0; i < length; i++) {
      const item = i < prev.length ? structuralShare(prev[i], next[i]) : next[i];

      shared[i] = item;
      if (same && !Object.is(item, prev[i])) same = false;
    }

    return (same ? prev : shared) as unknown as T;
  }

  if (isPlainObject(prev) && isPlainObject(next)) {
    const prevKeys = Object.keys(prev);
    const nextKeys = Object.keys(next);
    let same = prevKeys.length === nextKeys.length;
    const shared: Record<string, unknown> = {};

    for (const key of nextKeys) {
      const hasPrev = Object.prototype.hasOwnProperty.call(prev, key);
      const val = hasPrev ? structuralShare(prev[key], next[key]) : next[key];

      shared[key] = val;
      if (same && (!hasPrev || !Object.is(val, prev[key]))) {
        same = false;
      }
    }

    return (same ? prev : shared) as unknown as T;
  }

  return next;
}
