import type { components } from "@/sdk/BApi2";
import type {
  BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry,
  BakabaseInsideWorldModelsConstantsAdditionalItemsResourceAdditionalItem,
} from "@/sdk/Api";
import type { ManagementSource } from "@/features/management/api";

import envConfig from "@/config/env";
import { managedResourceCoverUrl } from "@/features/management/resourceApi";
import { IwFsType, PlaylistItemType, ResourceAdditionalItem } from "@/sdk/constants";

export type PlayList =
  components["schemas"]["Bakabase.InsideWorld.Business.Components.PlayList.Models.Domain.PlayList"];
export type PlayListItem =
  components["schemas"]["Bakabase.InsideWorld.Business.Components.PlayList.Models.Domain.PlayListItem"];
export type PlaylistResource =
  components["schemas"]["Bakabase.Abstractions.Models.Domain.Resource"];

export type EditablePlaylistItem = PlayListItem & {
  _uid: string;
};

let uidCounter = 0;

export function createPlaylistItemUid(): string {
  return `pli_${++uidCounter}`;
}

export function attachItemUids(items?: PlayListItem[] | null): EditablePlaylistItem[] {
  return (items ?? []).map((item) => ({
    ...item,
    _uid: createPlaylistItemUid(),
  }));
}

export function stripItemUids(items: EditablePlaylistItem[]): PlayListItem[] {
  return items.map(({ _uid: _ignored, ...rest }) => rest);
}

export const PLAYLIST_RESOURCE_ADDITIONAL_ITEMS = (ResourceAdditionalItem.DisplayName |
  ResourceAdditionalItem.MediaLibraryName |
  ResourceAdditionalItem.Cover) as BakabaseInsideWorldModelsConstantsAdditionalItemsResourceAdditionalItem;

export const PLAYLIST_INTERVAL_PRESETS = [2000, 3000, 5000, 10000] as const;

/**
 * Safely normalizes interval input (HeroUI NumberInput emits NaN when cleared,
 * which serializes as JSON null and causes backend int model binding to return 400).
 */
export function normalizeInterval(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.trunc(value));
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);

    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.trunc(parsed));
    }
  }

  return fallback;
}

export function formatIntervalSeconds(ms?: number): string {
  const safe = normalizeInterval(ms, 3000);
  const seconds = safe / 1000;

  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)}s`;
}

export { extractErrorMessage } from "./errorUtils";

export function getResourceCoverUrl(
  resource?: PlaylistResource,
  owner?: ManagementSource,
): string | undefined {
  if (!resource) return undefined;

  if (owner && !owner.isLocal) {
    if (!resource.covers?.length) return undefined;

    return managedResourceCoverUrl(owner, resource.id, 0, 128, 128);
  }

  const coverPath = resource.covers?.[0];

  if (!coverPath) return undefined;

  return `${envConfig.apiEndpoint}/tool/thumbnail?path=${encodeURIComponent(coverPath)}&w=128&h=128&cacheVersion=2`;
}

export function buildLocalPlaylistMediaEntries(
  fileGroups: string[][],
): BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry[] {
  const entries: BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry[] = [];

  for (const currentItemFiles of fileGroups) {
    if (!Array.isArray(currentItemFiles)) continue;
    for (const filePath of currentItemFiles) {
      const name = filePath.split(/[/\\]/).pop() || filePath;
      const ext = name.includes(".") ? name.split(".").pop() : undefined;

      entries.push({
        path: filePath,
        name,
        meaningfulName: name,
        ext,
        type: IwFsType.Unknown,
        passwordsForDecompressing: [],
      });
    }
  }

  return entries;
}

export function renderPlaylistItemDuration(item: PlayListItem): string {
  if (item.type === PlaylistItemType.Audio || item.type === PlaylistItemType.Video) {
    let duration = item.startTime ?? "";

    if (item.endTime) {
      duration += ` ~ ${item.endTime}`;
    }

    return duration;
  }

  return "";
}
