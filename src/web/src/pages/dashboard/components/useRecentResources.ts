import type { Resource } from "@/core/models/Resource";
import type { RecentResourceTab } from "./recentResourcesData";

import { useCallback, useEffect, useRef, useState } from "react";

import { buildRecentResourceSearch, RECENT_RESOURCE_LIMIT } from "./recentResourcesData";

import type { ManagementSource } from "@/features/management/api";
import { extractFederationErrorCode } from "@/core/federationErrors";
import {
  resourceSelectionKey,
  type ResourceSelectionKey,
} from "@/features/management/resourceIdentity";
import { createResourceApi } from "@/features/management/resourceApi";
import { compareOwnedResources } from "@/features/management/resourceSearch";
import { sourceSearchRevision } from "@/features/management/metadata";
import { ResourceAdditionalItem } from "@/sdk/constants";

type ResourcePage = { resources: Resource[]; totalCount: number; failedSources: string[] };

async function loadRecentResources(
  tab: RecentResourceTab,
  sources: ManagementSource[] | undefined,
  signal: AbortSignal,
): Promise<ResourcePage> {
  const search = buildRecentResourceSearch(tab);
  const owners = sources ?? [undefined];
  const resources: Resource[] = [];
  const failedSources: string[] = [];
  let totalCount = 0;
  for (let offset = 0; offset < owners.length; offset += 4) {
    signal.throwIfAborted();
    await Promise.all(
      owners.slice(offset, offset + 4).map(async (owner) => {
        const isRemoteRecommended = tab === "recommended" && Boolean(owner && !owner.isLocal);
        try {
          const response = await createResourceApi(owner).resource.searchResources(
            search,
            {
              additionalItems: ResourceAdditionalItem.All,
              saveSearch: false,
            },
            isRemoteRecommended ? { signal, showErrorToast: false } : { signal },
          );
          if (response.code) throw new Error(response.message || String(response.code));
          const rows = (response.data ?? []).slice(0, RECENT_RESOURCE_LIMIT) as Resource[];
          resources.push(...rows.map((resource) => (owner ? { ...resource, owner } : resource)));
          totalCount += response.totalCount ?? rows.length;
        } catch (error) {
          signal.throwIfAborted();
          if (
            isRemoteRecommended &&
            extractFederationErrorCode(error) === "MetadataQueryUnsupported"
          ) {
            return;
          }
          if (!owner || owners.length === 1) throw error;
          failedSources.push(owner.name);
        }
      }),
    );
  }
  if (owners.length && failedSources.length === owners.length)
    throw new Error("Recent resources unavailable");
  if (owners.length > 1) resources.sort((a, b) => compareOwnedResources(a, b, search.orders));
  return { resources: resources.slice(0, RECENT_RESOURCE_LIMIT), totalCount, failedSources };
}
type Snapshot = ResourcePage & {
  tab: RecentResourceTab;
  revision: string;
  status: "loading" | "ready" | "error";
};

export function useRecentResources(
  tab: RecentResourceTab,
  refreshKey: number,
  sources?: ManagementSource[],
) {
  const currentSources = useRef(sources);
  currentSources.current = sources;
  const revision = JSON.stringify([
    refreshKey,
    sources?.map((source) => [...sourceSearchRevision(source), source.name]),
  ]);
  const cache = useRef<{
    revision: string;
    pages: Partial<Record<RecentResourceTab, ResourcePage>>;
  }>({ revision, pages: {} });
  const deletedIds = useRef(new Set<ResourceSelectionKey>());
  const [retryKey, setRetryKey] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot>();

  useEffect(() => {
    if (cache.current.revision !== revision) {
      cache.current = { revision, pages: {} };
    }
    const cached = cache.current.pages[tab];

    if (cached) {
      setSnapshot({ ...cached, tab, revision, status: "ready" });

      return;
    }

    let active = true;
    const controller = new AbortController();

    setSnapshot({
      tab,
      revision,
      resources: [],
      totalCount: 0,
      failedSources: [],
      status: "loading",
    });
    loadRecentResources(tab, currentSources.current, controller.signal)
      .then((result) => {
        if (!active) return;
        const resources = result.resources.filter(
          (resource) => !deletedIds.current.has(resourceSelectionKey(resource)),
        );
        const page = {
          ...result,
          resources,
          totalCount: Math.max(
            resources.length,
            result.totalCount - (result.resources.length - resources.length),
          ),
        };

        cache.current.pages[tab] = page;
        setSnapshot({ ...page, tab, revision, status: "ready" });
      })
      .catch(() => {
        if (!active) return;
        setSnapshot({
          tab,
          revision,
          resources: [],
          totalCount: 0,
          failedSources: [],
          status: "error",
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [tab, revision, retryKey]);

  const retry = useCallback(() => {
    delete cache.current.pages[tab];
    setRetryKey((key) => key + 1);
  }, [tab]);

  const removeResources = useCallback((ids: ResourceSelectionKey[]) => {
    if (ids.length === 0) return;
    ids.forEach((id) => deletedIds.current.add(id));
    const remove = <T extends ResourcePage>(page: T): T => {
      const resources = page.resources.filter(
        (resource) => !deletedIds.current.has(resourceSelectionKey(resource)),
      );

      return {
        ...page,
        resources,
        totalCount: Math.max(0, page.totalCount - (page.resources.length - resources.length)),
      };
    };

    for (const key of Object.keys(cache.current.pages) as RecentResourceTab[]) {
      cache.current.pages[key] = remove(cache.current.pages[key]!);
    }
    setSnapshot((current) => (current ? remove(current) : current));
  }, []);

  // Never flash a different tab or pre-refresh list while its effect is being scheduled.
  const current = snapshot?.tab === tab && snapshot.revision === revision ? snapshot : undefined;

  return {
    resources: current?.resources ?? [],
    totalCount: current?.totalCount ?? 0,
    status: current?.status ?? "loading",
    failedSources: current?.failedSources ?? [],
    retry,
    removeResources,
  };
}
