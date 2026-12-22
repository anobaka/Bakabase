import { useLayoutEffect, useRef } from "react";

/** A grid card stays mounted in overscan. Retain its existing media subscriptions,
 * but let late search details or invalidations start new work only on re-entry. */
export function useVisibleMedia<T>(slice: T, mediaToken: number, deferred = false) {
  const lastVisible = useRef({ slice, mediaToken });

  useLayoutEffect(() => {
    if (!deferred) lastVisible.current = { slice, mediaToken };
  }, [deferred, slice, mediaToken]);

  return deferred ? lastVisible.current : { slice, mediaToken };
}
