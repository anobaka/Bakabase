import { useCallback, useEffect, useRef } from "react";

import type { Resource } from "@/core/models/Resource";
import { sourceKey } from "@/features/management/api";
import { createResourceApi } from "@/features/management/resourceApi";
import {
  resourceSelectionKey,
  type ResourceSelectionKey,
} from "@/features/management/resourceIdentity";
import {
  notifyResourcesSeenInList,
  subscribeResourcesSeenInList,
} from "@/services/ResourcesSeenInList";
import { useResourceEntitiesStore } from "@/stores/resourceEntities";

// Observe the actual card rectangles. Overscan, zero-area intersections and cards in
// a background tab must not consume results from a "never seen" search.
export function useSeenInList(
  active: boolean,
  setResources?: React.Dispatch<React.SetStateAction<Resource[]>>,
  listSessionId?: string,
) {
  const cards = useRef(new Map<Element, Resource>());
  const observer = useRef<IntersectionObserver>();
  const pending = useRef(new Set<ResourceSelectionKey>());

  useEffect(
    () =>
      subscribeResourcesSeenInList((owner, ids) => {
        const keys = ids.map((id) => resourceSelectionKey({ id, owner }));

        // Always patch the normalized entity store so store-backed cards update in place
        // without re-rendering ResourceTabContent or the virtualized Grid.
        useResourceEntitiesStore
          .getState()
          .patchMany(keys.map((key) => ({ key, patch: { seenInList: true } })));

        if (!setResources) return;
        const keySet = new Set(keys);

        setResources((previous) => {
          let changed = false;
          const next = previous.map((resource) => {
            if (resource.seenInList || !keySet.has(resourceSelectionKey(resource))) return resource;
            changed = true;
            return { ...resource, seenInList: true };
          });
          return changed ? next : previous;
        });
      }),
    [setResources],
  );

  useEffect(() => {
    if (!active || typeof IntersectionObserver === "undefined") return;
    let current: IntersectionObserver | undefined;
    const updateVisibility = () => {
      current?.disconnect();
      current = observer.current = undefined;
      if (document.hidden) return;

      current = new IntersectionObserver((entries, sender) => {
        if (current !== sender || document.hidden) return;
        const groups = new Map<string, { owner: Resource["owner"]; ids: number[] }>();
        for (const entry of entries) {
          if (
            !entry.isIntersecting ||
            !entry.intersectionRect.width ||
            !entry.intersectionRect.height
          )
            continue;
          const resource = cards.current.get(entry.target);
          if (!resource || resource.seenInList) continue;
          const { owner, id } = resource;
          if (
            owner &&
            !owner.isLocal &&
            (!owner.available || owner.metadata?.denied || owner.metadata?.sync.paused)
          )
            continue;
          const key = resourceSelectionKey(resource);
          if (pending.current.has(key)) continue;
          pending.current.add(key);
          const groupKey = owner && !owner.isLocal ? sourceKey(owner) : "local";
          const group = groups.get(groupKey) ?? { owner, ids: [] };
          group.ids.push(id);
          groups.set(groupKey, group);
        }
        for (const { owner, ids } of groups.values()) {
          const api = createResourceApi(owner);
          for (let offset = 0; offset < ids.length; offset += 100) {
            const batch = ids.slice(offset, offset + 100);
            void api.resource
              .markResourcesSeenInList(batch, { listSessionId }, { showErrorToast: false })
              .then((response) => {
                if (!response.code) notifyResourcesSeenInList(owner, batch);
              })
              .catch(() => {
                /* Retry when the card next appears. */
              })
              .finally(() =>
                batch.forEach((id) => pending.current.delete(resourceSelectionKey({ owner, id }))),
              );
          }
        }
      });
      observer.current = current;
      for (const node of cards.current.keys()) current.observe(node);
    };
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      document.removeEventListener("visibilitychange", updateVisibility);
      current?.disconnect();
      current = observer.current = undefined;
    };
  }, [active, listSessionId]);

  return useCallback((node: Element, resource: Resource) => {
    cards.current.set(node, resource);
    observer.current?.observe(node);
    return () => {
      observer.current?.unobserve(node);
      cards.current.delete(node);
    };
  }, []);
}
