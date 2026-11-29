import type {
  BakabaseServiceModelsViewDashboardOverviewViewModel,
  BakabaseServiceModelsViewDashboardMediaLibraryViewModel,
  BakabaseServiceModelsViewDashboardResourceOverviewViewModel,
} from "@/sdk/Api";
import type { ManagementSource } from "@/features/management/api";
import { sourceKey } from "@/features/management/api";
import { canReadSourceMetadata } from "@/features/management/metadata";

type Overview = BakabaseServiceModelsViewDashboardOverviewViewModel;
type Library = BakabaseServiceModelsViewDashboardMediaLibraryViewModel & {
  owner?: ManagementSource;
};
type ResourceOverview = BakabaseServiceModelsViewDashboardResourceOverviewViewModel;
type Metrics = Omit<ResourceOverview, "mediaLibraries"> & { mediaLibraries: Library[] };

function combine(
  entries: { owner: ManagementSource; overview: ResourceOverview }[],
): Metrics | undefined {
  if (!entries.length) return undefined;
  const total = (field: Exclude<keyof Metrics, "mediaLibraries">) =>
    entries.reduce((sum, { overview }) => sum + overview[field], 0);
  const libraries = entries.flatMap(({ owner, overview }) =>
    overview.mediaLibraries.map((library) => ({ ...library, owner })),
  );
  libraries.sort(
    (a, b) =>
      b.resourceCount - a.resourceCount ||
      a.owner.serverId.localeCompare(b.owner.serverId) ||
      a.id - b.id,
  );
  return {
    totalResourceCount: total("totalResourceCount"),
    localResourceCount: total("localResourceCount"),
    pendingResourceCount: total("pendingResourceCount"),
    collectionCount: total("collectionCount"),
    mediaLibraryCount: total("mediaLibraryCount"),
    thisWeekAddedCount: total("thisWeekAddedCount"),
    mediaLibraries: libraries.slice(0, 6),
  };
}

export function dashboardScope(data: Overview | undefined, selection: string) {
  const entries = (data?.sources ?? []).map(({ source, overview }) => {
    const name = source.name || source.serverId;
    const owner: ManagementSource = {
      ...source,
      name,
      libraryEpoch: source.libraryEpoch ?? "",
      metadata: source.metadata && { ...source.metadata, name: source.metadata.name || name },
    };
    return { owner, overview };
  });
  const hasPeers = entries.some(({ owner }) => !owner.isLocal);
  const selected = entries.find(({ owner }) => sourceKey(owner) === selection);
  const inScope = selection === "all" ? entries : selected ? [selected] : [];
  const included = inScope.flatMap(({ owner, overview }) =>
    overview && canReadSourceMetadata(owner) ? [{ owner, overview }] : [],
  );
  const metrics: Metrics | undefined =
    !entries.length && selection === "all" ? data : combine(included);
  const countsByDevice = included.map(({ owner, overview }) => ({
    owner,
    count: overview!.totalResourceCount,
  }));

  return {
    entries,
    inScope,
    hasPeers,
    selected: selected?.owner,
    metrics,
    countsByDevice,
    sources: included.map(({ owner }) => owner),
  };
}

export function dashboardCatalogPath(path: string, source?: ManagementSource) {
  if (!source) return path;
  return (
    path +
    "?" +
    new URLSearchParams({ serverId: source.serverId, libraryEpoch: source.libraryEpoch })
  );
}
