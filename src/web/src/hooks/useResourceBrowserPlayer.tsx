import type { BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry } from "@/sdk/Api";
import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { MediaBrowseScope } from "@/components/MediaPlayer/types";

import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { toast } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import MediaPlayer from "@/components/MediaPlayer";
import BApi from "@/sdk/BApi";
import { DataOrigin, IwFsType, MediaType } from "@/sdk/constants";
import { getEntryMediaType, mediaPathKey, selectInitialMediaIndex } from "@/components/MediaPlayer/media";
import { initialWindowBounds } from "@/components/Window/bounds";
import { MEDIA_PLAYER_WINDOW_PERSISTENCE_KEY } from "@/components/Window/persistence";
import { useResourceOwner } from "@/features/management/resourceContext";
import { ownerClient } from "@/features/management/api";
import RemotePathMappingHint from "@/features/playback/RemotePathMappingHint";
import ResourceBrowserWindow, {
  type ResourceBrowserFilesPage,
} from "@/features/management/ResourceBrowserWindow";

export interface ResourceBrowserPlayerOptions {
  scope?: MediaBrowseScope;
  onOpenAlternative?: (filePath: string) => void | Promise<void>;
  canOpenAlternative?: (filePath: string) => boolean;
}

const ARCHIVE_EXTENSIONS = new Set(["zip", "rar", "7z", "tar", "bz2", "gz", "tgz"]);

const toEntry = (
  path: string,
  detectArchive = false,
): BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry => {
  const name = path.split(/[/\\]/).pop() || path;
  const ext = name.includes(".") ? name.split(".").pop() : undefined;
  const isArchive = detectArchive && !!ext && ARCHIVE_EXTENSIONS.has(ext.toLowerCase());

  return {
    path,
    name,
    meaningfulName: name,
    ext,
    type: isArchive ? IwFsType.CompressedFileEntry : IwFsType.Unknown,
    passwordsForDecompressing: [],
  };
};

/**
 * Opens a resource in the built-in browser player.
 *
 * This is what the Play button does on a device that is not the host: launching
 * a player through the API would start it on the host's desktop, where nobody is
 * watching. Streaming into the page is the only playback the requesting device
 * can actually see.
 */
export const useResourceBrowserPlayer = () => {
  const { t } = useTranslation();
  const { createWindow } = useBakabaseContext();
  const owner = useResourceOwner();

  return useCallback(
    async (
      resource: ResourceModel,
      initialPath?: string,
      options: ResourceBrowserPlayerOptions = {},
    ) => {
      if (owner && !owner.isLocal) {
        const request = ownerClient(owner);
        const response = await request<ResourceBrowserFilesPage>("resourceBrowserFiles", {
          id: resource.id,
          query: {
            offset: ["0"],
            pageSize: ["100"],
            scope: [options.scope === "configured" ? "configured" : "all"],
            ...(initialPath ? { initialPath: [initialPath] } : {}),
          },
        });

        if (!response.data || (!response.data.items.length && options.scope !== "configured")) {
          toast.default(t<string>("resource.play.noFilesToPreview"));

          return;
        }
        const bounds = initialWindowBounds(
          { initialSize: { width: 1120, height: 760 } },
          window.innerWidth,
          window.innerHeight,
        );
        const selected =
          response.data.items.find((item) => item.key === initialPath) ?? response.data.items[0];
        const remoteStartsWithImage =
          selected !== undefined && getEntryMediaType(toEntry(selected.key)) === MediaType.Image;

        createWindow(
          ResourceBrowserWindow,
          {
            source: owner,
            resource,
            initialPage: response.data,
            initialPath,
            options,
          },
          {
            title: `${resource.displayName || resource.path} · ${owner.name}`,
            persistenceKey: MEDIA_PLAYER_WINDOW_PERSISTENCE_KEY,
            persistent: true,
            presentation: remoteStartsWithImage ? "lightbox" : "window",
            initialSize: { width: bounds.width, height: bounds.height },
            initialPosition: { x: bounds.x, y: bounds.y },
          },
        );

        if (selected)
          void request("resourceMarkPlayed", {
            id: resource.id,
            query: { item: [selected.key] },
          }).catch(() => {});

        return;
      }

      let locatedPaths =
        resource.playableItems
          ?.filter((item) => item.origin === DataOrigin.FileSystem)
          .map((item) => item.key)
          .filter((path): path is string => !!path) ?? [];
      let candidatesKnown = resource.playableItems !== undefined;

      // Instant-launch fast path: when opening a local folder whose playable images are already
      // known on the card (or when an explicit image path was requested under default scope),
      // open the immersive lightbox immediately on frame 1 and expand the full folder in the background.
      if (!resource.isFile && options.scope !== "configured") {
        const seedPaths = initialPath
          ? [initialPath, ...locatedPaths.filter((p) => mediaPathKey(p) !== mediaPathKey(initialPath))]
          : locatedPaths;
        const seedEntries = seedPaths.map((path) => toEntry(path));
        const seedSelected =
          seedEntries[selectInitialMediaIndex(seedEntries, initialPath ? [initialPath] : locatedPaths)];

        if (seedSelected && getEntryMediaType(seedSelected) === MediaType.Image) {
          const { x, y, width, height } = initialWindowBounds(
            { initialSize: { width: 1120, height: 760 } },
            window.innerWidth,
            window.innerHeight,
          );

          createWindow(
            MediaPlayer,
            {
              entries: seedEntries,
              defaultActiveIndex: Math.max(0, seedEntries.indexOf(seedSelected)),
              resourceScope: true,
              initialScope: options.scope,
              configuredPaths: candidatesKnown ? locatedPaths : undefined,
              expandDirectoryPath: resource.path,
              expandConfiguredResourceId: candidatesKnown ? undefined : resource.id,
              initialSelectedPath: seedSelected.path,
              autoLightboxForImage: true,
              onOpenAlternative: options.onOpenAlternative,
              canOpenAlternative: options.canOpenAlternative,
              renderFooterExtra: (filePath: string) => (
                <RemotePathMappingHint compact filePath={filePath} source={owner} />
              ),
              renderOperations: (): any => {},
            },
            {
              title: resource.displayName,
              persistenceKey: MEDIA_PLAYER_WINDOW_PERSISTENCE_KEY,
              persistent: true,
              presentation: "lightbox",
              initialSize: { width, height },
              initialPosition: { x, y },
            },
          );

          void BApi.resource
            .markResourceAsPlayed(resource.id, { item: seedSelected.path })
            .catch(() => {});

          return;
        }
      }

      const needDiscovery =
        (!initialPath && !candidatesKnown) || (options.scope === "configured" && !candidatesKnown);
      const filesPromise = resource.isFile
        ? Promise.resolve({ code: 0, data: [resource.path] })
        : BApi.file.getAllFiles(
            { path: resource.path },
            { signal: AbortSignal.timeout(15_000) },
          );
      const locatedPromise = needDiscovery
        ? BApi.resource
            .getResourcePlayableItems(resource.id, {
              signal: AbortSignal.timeout(10_000),
            })
            .catch(() => null)
        : Promise.resolve(null);

      let rsp;
      let locatedRsp;

      try {
        [rsp, locatedRsp] = await Promise.all([filesPromise, locatedPromise]);
      } catch {
        toast.danger(t("mediaPlayer.filesFailed"));

        return;
      }

      if (rsp.code || !rsp.data) {
        toast.danger(t("mediaPlayer.filesFailed"));

        return;
      }

      if (rsp.data.length === 0) {
        toast.default(t<string>("resource.play.noFilesToPreview"));

        return;
      }

      if (locatedRsp && !locatedRsp.code && locatedRsp.data) {
        candidatesKnown = true;
        locatedPaths = locatedRsp.data
          .filter((item) => item.origin === DataOrigin.FileSystem)
          .map((item) => item.key)
          .filter((path): path is string => !!path);
      }

      if (options.scope === "configured" && !candidatesKnown) {
        toast.danger(t("mediaPlayer.scope.failed"));

        return;
      }

      const entries = rsp.data.flatMap((path) => (path ? [toEntry(path, resource.isFile)] : []));
      const candidateKeys = new Set(locatedPaths.map(mediaPathKey));
      const initialEntries =
        options.scope === "configured"
          ? entries.filter((entry) => candidateKeys.has(mediaPathKey(entry.path)))
          : entries;
      const selectedEntry =
        initialEntries[
          selectInitialMediaIndex(initialEntries, initialPath ? [initialPath] : locatedPaths)
        ];
      const defaultActiveIndex = selectedEntry ? entries.indexOf(selectedEntry) : 0;
      const startsWithImage =
        selectedEntry !== undefined && getEntryMediaType(selectedEntry) === MediaType.Image;
      const isSingleArchive =
        entries.length === 1 && entries[0]?.type === IwFsType.CompressedFileEntry;
      const { x, y, width, height } = initialWindowBounds(
        { initialSize: { width: 1120, height: 760 } },
        window.innerWidth,
        window.innerHeight,
      );

      createWindow(
        MediaPlayer,
        {
          entries,
          defaultActiveIndex,
          resourceScope: !resource.isFile,
          initialScope: options.scope,
          configuredPaths: candidatesKnown ? locatedPaths : undefined,
          autoLightboxForImage: isSingleArchive,
          onOpenAlternative: options.onOpenAlternative,
          canOpenAlternative: options.canOpenAlternative,
          renderFooterExtra: (filePath: string) => (
            <RemotePathMappingHint compact filePath={filePath} source={owner} />
          ),
          renderOperations: (): any => {},
        },
        {
          title: resource.displayName,
          persistenceKey: MEDIA_PLAYER_WINDOW_PERSISTENCE_KEY,
          persistent: true,
          presentation: startsWithImage ? "lightbox" : "window",
          initialSize: { width, height },
          initialPosition: { x, y },
        },
      );

      // Playing through the API records history as a side effect; playing in the
      // browser never did, so "last played" would stay empty for everything
      // watched from another device. Failing to record must not break playback.
      if (!selectedEntry) return;
      try {
        await BApi.resource.markResourceAsPlayed(resource.id, {
          item: selectedEntry.path,
        });
      } catch {
        // ignored
      }
    },
    [createWindow, t, owner],
  );
};
