import type { ManagementSource } from "@/features/management/api";

type Listener = (owner: ManagementSource | undefined, ids: readonly number[]) => void;
const listeners = new Set<Listener>();

export function subscribeResourcesSeenInList(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyResourcesSeenInList(
  owner: ManagementSource | undefined,
  ids: readonly number[],
) {
  for (const listener of listeners) listener(owner, ids);
}
