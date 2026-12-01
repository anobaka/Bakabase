"use client";

import type { PlayableItem, Resource as ResourceModel } from "@/core/models/Resource";

import { FolderOutlined, PlayCircleOutlined, VideoCameraOutlined } from "@ant-design/icons";
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";

import { isNativePlayerMediaType } from "../PlayOnThisDevice/playerSchemes";

import NoPlayableFilesModal from "./NoPlayableFilesModal";
import { DesktopPlaybackGuide, useDesktopPlaybackGuidanceAvailable } from "./DesktopPlaybackGuide";
import {
  pathMediaType,
  summarizePlayablePaths,
  preferredPlaybackMode,
  playbackFileConditions,
  type PlaybackChoice,
} from "./playbackPolicy";
import { originalSourceActions, sourceActionTarget } from "./sourceActions";

import { Button, Chip, Modal } from "@/components/bakaui";
import { splitPathIntoSegments, standardizePath } from "@/components/utils";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import BusinessConstants from "@/components/BusinessConstants";
import {
  ClientMode,
  DataOrigin,
  DataStatus,
  ResourceDataType,
  ResourceSource,
} from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";
import { usePlayableItemResolution } from "@/hooks/usePlayableItemResolution";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useRemoteAccessStore, useUserSideActionsRunHere } from "@/stores/remoteAccess";
import { useSourceResourceProfile } from "@/features/playback/resourceProfiles";
import { nativePlaybackError } from "@/features/playback/nativePlaybackError";
import { checkPlaybackMapping } from "@/features/playback/checkPlaybackMapping";
import {
  availablePlaybackMethods,
  nativeTransportFor,
  runPlaybackPriority,
  usePlaybackPriority,
  type NativeTransport,
} from "@/features/playback/playbackPriority";
import { reportClientFailure } from "@/core/clientFailures";
import { useResourceBrowserPlayer } from "@/hooks/useResourceBrowserPlayer";
import PlayOnThisDevice from "@/components/Resource/components/PlayOnThisDevice";
import { useOpenResourceDirectory } from "@/hooks/useOpenResourceDirectory";
import { openExternalUrl } from "@/utils/openExternalUrl";
import { trackAnalyticsEvent } from "@/services/Analytics";
import { isDesktopAppWindow } from "@/utils/clientSurface";

// Play control status for UI rendering
export type PlayControlStatus = "idle" | "loading" | "ready" | "not-found" | "failed";

// FileSystem discovery status
export type FsDiscoveryStatus = "idle" | "loading" | "ready" | "failed";

export type SourceEntry = {
  source: DataOrigin;
  items: PlayableItem[];
};

export type PlayControlPortalProps = {
  status: PlayControlStatus;
  /** Available sources, ordered for this device's preferred playback method. */
  sources: SourceEntry[];
  /** Whether the resource has a local file path */
  hasPath: boolean;
  /** Whether the resource is a file (affects open folder behavior) */
  isFile: boolean;
  /** FileSystem discovery status (for showing loading on FS button) */
  fsDiscoveryStatus: FsDiscoveryStatus;
  /** Play items from a specific source */
  onPlaySource: (source: DataOrigin) => void;
  sourceActionLabel?: (source: DataOrigin) => string;
  /** Original webpages remain separate from playback and discovery state. */
  originalSourceActions?: { key: string; label: string; onOpen: () => void }[];
  discoveryFailed?: boolean;
  onDiscoveryFailure?: () => void;
  /** Open the resource's folder */
  onOpenFolder: () => void;
  openFolderLabel: string;
  /** Handle click when no playable items found */
  onNotFound: () => void;
  /** Trigger FileSystem SSE discovery (call when FS button becomes visible) */
  triggerFsDiscovery: () => void;
  onPlayInBrowser?: () => void;
  onChoosePlayback?: () => void;
  onDesktopPlaybackGuide?: () => void;
  /** Select a concrete discovered video before choosing its playback method. */
  onPlayVideos?: () => void;
  browserPlaybackAvailable?: boolean;
  browserPlaybackIsDefault?: boolean;
  playbackCaption?: string;
  playbackReady?: boolean;
};

type Props = {
  resource: ResourceModel;
  PortalComponent: React.FC<PlayControlPortalProps>;
  afterPlaying?: () => any;
};

type Directory = {
  relativePath: string;
  groups: Group[];
};

type Group = {
  extension: string;
  files: File[];
  showAll?: boolean;
};

type File = {
  name: string;
  path: string;
};

const splitIntoDirs = (paths: string[], prefix?: string): Directory[] => {
  const groups: Directory[] = [];
  const stdPrefix = standardizePath(prefix) ?? "";

  for (const path of paths) {
    const stdPath = standardizePath(path)!;
    const relativePath = stdPath.replace(stdPrefix, "");
    const segments = splitPathIntoSegments(relativePath);
    const relativeDir = segments
      .slice(0, segments.length - 1)
      .join(BusinessConstants.pathSeparator);
    let dir = groups.find((g) => g.relativePath == relativeDir);

    if (!dir) {
      dir = {
        relativePath: relativeDir,
        groups: [],
      };
      groups.push(dir);
    }
    const extension = segments[segments.length - 1]!.split(".").pop()!;
    let group = dir.groups.find((g) => g.extension == extension);

    if (!group) {
      group = {
        extension,
        files: [],
      };
      dir.groups.push(group);
    }
    group.files.push({
      name: segments[segments.length - 1]!,
      path,
    });
  }

  return groups;
};

const DefaultVisibleFileCount = 5;
const VideoSelectionPageSize = 50;

/**
 * Ask whichever machine is meant to play this to play it.
 *
 * Through the SDK rather than a bare fetch, because the answer is no longer
 * always the server's: a managed server's relay intercepts this endpoint, and
 * its refusals — the library is not mapped on this machine, this build cannot
 * do it yet — arrive as ordinary error responses. A raw fetch swallowed
 * them into an opaque failure.
 */
const playItemApi = async (
  api: ReturnType<typeof useResourceApi>,
  resourceId: number,
  origin: DataOrigin,
  key: string,
  explicitChoice = false,
  nativeTransport?: NativeTransport,
) =>
  await api.resource.playResourceItem(
    resourceId,
    {
      origin,
      key,
      ...(explicitChoice ? { explicitChoice: true } : {}),
      ...(nativeTransport ? { nativeTransport } : {}),
    },
    { showErrorToast: false },
  );

export type PlayControlRef = {
  triggerDiscovery: () => void;
};

const PlayControl = forwardRef<PlayControlRef, Props>(function PlayControl(
  { resource, PortalComponent, afterPlaying },
  ref,
) {
  const api = useResourceApi();
  const source = useResourceOwner();
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const uiOptionsStore = useUiOptionsStore();
  const hasNativeBridge = useUserSideActionsRunHere();
  const appWindow = isDesktopAppWindow();
  const desktopGuidanceAvailable = useDesktopPlaybackGuidanceAvailable();
  const [desktopGuidanceVisible, setDesktopGuidanceVisible] = useState(false);
  const openInBrowserPlayer = useResourceBrowserPlayer();
  const folderAction = useOpenResourceDirectory();
  const resourceUiOptions = uiOptionsStore.data?.resource;
  const currentServerId = useRemoteAccessStore((state) => state.serverId);
  const managing = useRemoteAccessStore((state) => state.clientMode === ClientMode.PureClient);
  const nested = managing && !!source && !source.isLocal;
  const userSideActionsRunHere = hasNativeBridge && !nested;
  const openingTarget =
    source && !source.isLocal
      ? `node:${source.serverId}:${source.libraryEpoch}`
      : currentServerId && (managing || !userSideActionsRunHere)
        ? `server:${currentServerId}`
        : undefined;
  // The relay can use this device's profiles and launchers for its direct owner only.
  const opening = useSourceResourceProfile(nested ? undefined : openingTarget, resource.id);
  const priority = usePlaybackPriority();
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [resource.id, openingTarget],
  );
  const playbackConditions = {
    desktop: appWindow && userSideActionsRunHere,
    remote: (!!source && !source.isLocal) || managing,
  };

  // Use the playable item resolution hook which handles SSE discovery internally
  const resolution = usePlayableItemResolution(resource);

  const [dirs, setDirs] = useState<Directory[]>();
  const [modalVisible, setModalVisible] = useState(false);
  const [discoveryFailureVisible, setDiscoveryFailureVisible] = useState(false);
  const [openingFailureVisible, setOpeningFailureVisible] = useState(false);
  const [retryingOpening, setRetryingOpening] = useState(false);
  const [modalSource, setModalSource] = useState<DataOrigin | null>(null);
  const [modalPlaybackOverride, setModalPlaybackOverride] = useState<PlaybackChoice>();
  const [videoSelectionVisible, setVideoSelectionVisible] = useState(false);
  const [visibleVideoCount, setVisibleVideoCount] = useState(VideoSelectionPageSize);

  const effectiveGroups = useMemo(
    () =>
      resolution.groups
        .filter((group) => [DataOrigin.FileSystem, DataOrigin.Steam].includes(group.origin))
        .map((group) => ({
          ...group,
          items:
            group.origin === DataOrigin.FileSystem
              ? group.status === DataStatus.Ready
                ? group.items.filter(
                    (item) => typeof item.key === "string" && item.key.trim().length > 0,
                  )
                : []
              : group.items,
        })),
    [resolution.groups],
  );

  // Map resolution groups to SourceEntry[] for the PortalComponent
  const sources: SourceEntry[] = useMemo(
    () =>
      effectiveGroups
        .filter((g) => g.items.length > 0)
        .map((g) => ({ source: g.origin, items: g.items }))
        .sort((a, b) =>
          !userSideActionsRunHere
            ? Number(b.source === DataOrigin.FileSystem) -
              Number(a.source === DataOrigin.FileSystem)
            : 0,
        ),
    [effectiveGroups, userSideActionsRunHere],
  );

  // Build sourceGroups map for handlePlaySource
  const sourceGroups = useMemo(() => {
    const groups = new Map<DataOrigin, PlayableItem[]>();

    for (const g of effectiveGroups) {
      if (g.items.length > 0) {
        groups.set(g.origin, g.items);
      }
    }

    return groups;
  }, [effectiveGroups]);

  // All playable items from all groups
  const playableItems = useMemo(() => effectiveGroups.flatMap((g) => g.items), [effectiveGroups]);
  const fsItems = useMemo(
    () => playableItems.filter((item) => item.origin === DataOrigin.FileSystem),
    [playableItems],
  );
  const collection = useMemo(
    () =>
      summarizePlayablePaths(
        fsItems.length > 0
          ? fsItems.map((item) => item.key)
          : resource.isFile && resource.path
            ? [resource.path]
            : [],
      ),
    [fsItems, resource.isFile, resource.path],
  );
  const resourceKind = collection.kind;
  const representativePath = fsItems[0]?.key ?? resource.path;
  const openingChoice = opening.choice();
  const rulesUnavailable = !nested && (
    opening.unavailable || (!openingChoice && priority.error && !priority.supportsTransport));
  const preferredPlayback = preferredPlaybackMode(
    openingChoice,
    priority.order,
    {
      ...playbackConditions,
      ...(collection.isMixed
        ? {}
        : playbackFileConditions(fsItems[0]?.key ?? (resource.isFile ? resource.path : undefined))),
    },
    userSideActionsRunHere,
  );
  const playbackCaption = rulesUnavailable
    ? t("resource.playback.chooseMethod")
    : preferredPlayback === "browser"
      ? t(
          resourceKind === "audio" || resourceKind === "video"
            ? "resource.playOnThisDevice.playInBrowser"
            : "resource.playOnThisDevice.viewInBrowser",
        )
      : preferredPlayback === "ask"
        ? t("resource.playback.chooseMethod")
        : t("resource.playOnThisDevice.desktopPlayer");
  const orderedSources = [...sources].sort((a, b) =>
    preferredPlayback === "browser" || preferredPlayback === "ask"
      ? Number(b.source === DataOrigin.FileSystem) - Number(a.source === DataOrigin.FileSystem)
      : 0,
  );

  // FileSystem discovery status for the portal
  const fsDiscoveryStatus: FsDiscoveryStatus = useMemo(() => {
    const fsGroup = resolution.groups.find((g) => g.origin === DataOrigin.FileSystem);

    if (!fsGroup) {
      // Check if there's a FS dataState at all
      const hasFsState = resource.dataStates?.some(
        (s) => s.dataType === ResourceDataType.PlayableItem && s.origin === DataOrigin.FileSystem,
      );

      if (!hasFsState) return "ready";

      return "idle";
    }
    if (fsGroup.status === DataStatus.Failed) return "failed";
    if (fsGroup.status === DataStatus.Ready) return "ready";
    if (fsGroup.status === DataStatus.NotStarted) return "loading";

    return "ready";
  }, [resolution.groups, resource.dataStates]);

  // Map overall status
  const status: PlayControlStatus = useMemo(() => {
    if (effectiveGroups.some((group) => group.items.length > 0)) return "ready";
    if (effectiveGroups.some((group) => group.status === DataStatus.NotStarted)) return "loading";
    if (effectiveGroups.some((group) => group.status === DataStatus.Failed)) return "failed";

    return fsDiscoveryStatus === "idle" ? "idle" : "not-found";
  }, [effectiveGroups, fsDiscoveryStatus]);

  // Update dirs from filesystem playable files
  useEffect(() => {
    const fsPaths = playableItems
      .filter((i) => i.origin === DataOrigin.FileSystem)
      .map((i) => i.key);

    if (fsPaths.length > 0 && !resource.isFile) {
      setDirs(splitIntoDirs(fsPaths, resource.path));
    }
  }, [playableItems, resource.isFile, resource.path]);

  // Reset dirs when resource changes
  useEffect(() => {
    setDirs(undefined);
    setModalSource(null);
    setModalPlaybackOverride(undefined);
    setVideoSelectionVisible(false);
    setDiscoveryFailureVisible(false);
    setOpeningFailureVisible(false);
  }, [resource.id]);

  useImperativeHandle(
    ref,
    () => ({
      triggerDiscovery: () => resolution.triggerDiscovery(DataOrigin.FileSystem),
    }),
    [resolution.triggerDiscovery],
  );

  // Play a PlayableItem via unified PlayItem API (all sources go through resolvers)
  const launchNativeItem = async (
    item: PlayableItem,
    explicitChoice = false,
    transport?: NativeTransport,
  ) => {
    const analyticsProperties = {
      playback_mode: "native",
      source_scope: source && !source.isLocal ? "managed" : "local",
    };
    trackAnalyticsEvent("playback_requested", analyticsProperties);
    let rsp;
    try {
      rsp = await playItemApi(api, resource.id, item.origin, item.key, explicitChoice, transport);
      if (rsp.code) throw rsp;
    } catch (e) {
      trackAnalyticsEvent("playback_handoff", { ...analyticsProperties, outcome: "failed" });
      throw e;
    }
    trackAnalyticsEvent("playback_handoff", { ...analyticsProperties, outcome: "success" });
    if (item.origin === DataOrigin.Steam)
      toast(t<string>("resource.playbackActions.steamRequested"));
    else toast.success(t<string>("Opened"));
    afterPlaying?.();
  };

  const playInBrowser = (initialPath?: string) => {
    trackAnalyticsEvent("playback_requested", {
      playback_mode: "browser",
      source_scope: source && !source.isLocal ? "managed" : "local",
    });
    void openInBrowserPlayer(resource, initialPath, {
      onOpenAlternative: (path) => choosePlayback({ origin: DataOrigin.FileSystem, key: path }),
      canOpenAlternative: (path) =>
        !nested && (userSideActionsRunHere || isNativePlayerMediaType(pathMediaType(path))),
    })
      .then(() => afterPlaying?.())
      .catch((e) => toast.error(String(e)));
  };

  const playNativeItem = async (item: PlayableItem, explicitChoice = false) => {
    const current = generation.current;
    try {
      if (item.origin !== DataOrigin.FileSystem || !priority.supportsTransport) {
        await launchNativeItem(item, explicitChoice);
        return;
      }
      const methods = availablePlaybackMethods(
        priority.order,
        { ...playbackConditions, ...playbackFileConditions(item.key) },
        explicitChoice,
      );
      if (!methods.length) {
        choosePlayback(item, t("resource.playbackPolicy.preferredUnavailable"));
        return;
      }
      await runPlaybackPriority(methods, async (method) => {
        if (method === "remoteMapped") {
          if (managing && currentServerId && (!source || source.isLocal))
            await checkPlaybackMapping({ kind: "relay", serverId: currentServerId }, item.key);
          else if (!managing && source && !source.isLocal)
            await checkPlaybackMapping({ kind: "manager", serverId: source.serverId }, item.key);
        }
        if (generation.current !== current) return;
        if (method === "builtIn") playInBrowser(item.key);
        else await launchNativeItem(item, explicitChoice, nativeTransportFor(method));
      });
    } catch (failure) {
      if (generation.current !== current) return;
      if (failure instanceof Response && reportClientFailure(failure, failure)) return;
      const message =
        nativePlaybackError(failure, item.key, t) ||
        t<string>("resource.playbackPolicy.nativeFailed");
      if (item.origin === DataOrigin.FileSystem) choosePlayback(item, message);
      else toast.error(message);
    }
  };

  const choosePlayback = (item?: PlayableItem, unavailableReason?: string) => {
    const selectedPath = item?.key ?? representativePath;

    if (!selectedPath) return;
    createPortal(PlayOnThisDevice, {
      resource,
      source,
      filePath: selectedPath,
      isMixed: !item && collection.isMixed,
      unavailableReason,
      allowExternalPlayers: !nested,
      offerDesktopGuidance: !nested && fsDiscoveryStatus === "ready" && (!!item || fsItems.length > 0),
      onPlayInBrowser: () => playInBrowser(item?.key),
      onPlayVideos:
        !item && videoItems.length > 0 && fsDiscoveryStatus === "ready"
          ? handlePlayVideos
          : undefined,
      onPlayNative: userSideActionsRunHere
        ? () =>
            item
              ? void playNativeItem(item, true)
              : handlePlaySource(DataOrigin.FileSystem, { mode: "native" })
        : undefined,
    });
  };

  const videoItems = useMemo(() => {
    const fsItemsByPath = new Map(fsItems.map((item) => [item.key, item]));

    return collection.videoPaths.map((path) => fsItemsByPath.get(path)!).filter(Boolean);
  }, [fsItems, collection.videoPaths]);
  const handlePlayVideos = () => {
    if (fsDiscoveryStatus !== "ready") return;
    if (videoItems.length === 1) choosePlayback(videoItems[0]);
    else if (videoItems.length > 1) {
      setVisibleVideoCount(VideoSelectionPageSize);
      setVideoSelectionVisible(true);
    }
  };

  const playItem = async (item: PlayableItem, override?: PlaybackChoice) => {
    if (item.origin === DataOrigin.Steam) {
      const action = sourceActionTarget(ResourceSource.Steam, item.key);

      if (!action) {
        toast.error(t<string>("resource.playbackActions.invalidSource"));

        return;
      }
      if (!appWindow || !userSideActionsRunHere) {
        window.open(action.href, "_self");
        toast(t<string>("resource.playbackActions.steamRequested"));

        return;
      }
    }
    if (item.origin === DataOrigin.FileSystem) {
      const choice = override ?? openingChoice;
      const method = preferredPlaybackMode(
        choice,
        priority.order,
        { ...playbackConditions, ...playbackFileConditions(item.key) },
        userSideActionsRunHere,
      );

      if (method === "browser") {
        playInBrowser(item.key);

        return;
      }
      if (method === "ask") {
        choosePlayback(
          item,
          choice?.mode === "native" ? t("resource.playbackPolicy.preferredUnavailable") : undefined,
        );

        return;
      }
    }
    // Files execute on the viewing device only when its native bridge is available.
    if (!userSideActionsRunHere) {
      if (item.origin === DataOrigin.FileSystem) {
        // Browser playback is one option among several: for anything the browser
        // cannot demux, handing the file to a native player on this device is
        // both better quality and free for the server.
        choosePlayback(item);
      } else {
        toast.error(t<string>("resource.play.hostOnly"));
      }

      return;
    }

    await playNativeItem(
      item,
      item.origin === DataOrigin.FileSystem && (override ?? openingChoice)?.mode === "native",
    );
  };

  /** Play items from a specific source, handling single/multiple items */
  const handlePlaySource = useCallback(
    (source: DataOrigin, override?: PlaybackChoice) => {
      if (source === DataOrigin.FileSystem) {
        if (!override && rulesUnavailable) {
          setOpeningFailureVisible(true);

          return;
        }
        if (!override && (!opening.ready || !priority.ready)) return;
      }
      const items = sourceGroups.get(source) ?? [];

      if (items.length === 0) return;
      if (source === DataOrigin.FileSystem && !override && preferredPlayback === "browser") {
        playInBrowser(items.length === 1 ? items[0]?.key : undefined);

        return;
      }
      if (source === DataOrigin.FileSystem && !override && preferredPlayback === "ask") {
        choosePlayback(
          undefined,
          openingChoice?.mode === "native"
            ? t("resource.playbackPolicy.preferredUnavailable")
            : undefined,
        );

        return;
      }
      const selectedChoice =
        source === DataOrigin.FileSystem ? (override ?? openingChoice) : undefined;

      if (items.length === 1) {
        playItem(items[0]!, selectedChoice);

        return;
      }

      // Multiple items - check auto-select preference
      if (resourceUiOptions?.autoSelectFirstPlayableFile) {
        playItem(items[0]!, selectedChoice);

        return;
      }

      // Show modal filtered to this source
      if (source === DataOrigin.FileSystem && !resource.isFile) {
        const fsItems = sourceGroups.get(DataOrigin.FileSystem) ?? [];

        if (fsItems.length > 0) {
          const fsPaths = fsItems.map((i) => i.key);
          const computedDirs = splitIntoDirs(fsPaths, resource.path);

          setDirs(computedDirs);
        }
      }
      setModalSource(source);
      setModalPlaybackOverride(selectedChoice);
      setModalVisible(true);
    },
    [
      sourceGroups,
      resourceUiOptions?.autoSelectFirstPlayableFile,
      resource.path,
      resource.isFile,
      preferredPlayback,
      openingChoice,
      userSideActionsRunHere,
      collection.isMixed,
      appWindow,
      priority,
      rulesUnavailable,
      opening.snapshot,
      opening.ready,
      opening.unavailable,
    ],
  );

  /** Open the resource's folder */
  const handleOpenFolder = useCallback(() => {
    folderAction.open(resource);
  }, [resource, folderAction.open]);

  /** Handle click when no playable files found */
  const handleNotFound = useCallback(() => {
    if (effectiveGroups.some((group) => group.status === DataStatus.Failed)) {
      setDiscoveryFailureVisible(true);

      return;
    }
    createPortal(NoPlayableFilesModal, {
      resourceId: resource.id,
      hasPath: !!resource.path,
    });
  }, [resource.id, resource.path, effectiveGroups]);

  const failedGroups = effectiveGroups.filter((group) => group.status === DataStatus.Failed);
  const sourceActionLabel = (source: DataOrigin) =>
    source === DataOrigin.Steam ? t("resource.playbackActions.openSteam") : playbackCaption;
  const originalActions = originalSourceActions(resource.sourceLinks).map(({ source, href }) => ({
    key: href,
    label: t("resource.playbackActions.openOriginal", { source: ResourceSource[source] }),
    onOpen: () => openExternalUrl(href, !appWindow),
  }));

  // Get items to display in modal (filtered by selected source or all)
  const modalItems = modalSource ? (sourceGroups.get(modalSource) ?? []) : playableItems;
  const isFileSystemModal =
    modalSource === DataOrigin.FileSystem ||
    (!modalSource && sourceGroups.has(DataOrigin.FileSystem));

  return (
    <>
      {desktopGuidanceVisible && (
        <DesktopPlaybackGuide onClose={() => setDesktopGuidanceVisible(false)} />
      )}
      <PortalComponent
        browserPlaybackAvailable={!!resource.path}
        browserPlaybackIsDefault={!rulesUnavailable && preferredPlayback === "browser"}
        discoveryFailed={failedGroups.length > 0}
        fsDiscoveryStatus={fsDiscoveryStatus}
        hasPath={!!resource.path}
        isFile={resource.isFile}
        openFolderLabel={folderAction.label}
        originalSourceActions={originalActions}
        playbackCaption={playbackCaption}
        playbackReady={priority.ready && (opening.ready || opening.unavailable)}
        sourceActionLabel={sourceActionLabel}
        sources={orderedSources}
        status={status}
        triggerFsDiscovery={() => resolution.triggerDiscovery(DataOrigin.FileSystem)}
        onChoosePlayback={() => choosePlayback()}
        onDesktopPlaybackGuide={
          !nested && desktopGuidanceAvailable && fsItems.length > 0 && fsDiscoveryStatus === "ready"
            ? () => setDesktopGuidanceVisible(true)
            : undefined
        }
        onDiscoveryFailure={() => setDiscoveryFailureVisible(true)}
        onNotFound={handleNotFound}
        onOpenFolder={handleOpenFolder}
        onPlayInBrowser={() => playInBrowser()}
        onPlaySource={handlePlaySource}
        onPlayVideos={
          videoItems.length > 0 && fsDiscoveryStatus === "ready" ? handlePlayVideos : undefined
        }
      />
      <Modal
        footer={false}
        size="sm"
        title={t("resource.playback.chooseMethod")}
        visible={openingFailureVisible}
        onClose={() => setOpeningFailureVisible(false)}
      >
        <p className="mb-3 text-sm text-warning" role="alert">
          {t("resource.playbackPolicy.rulesUnavailable")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            isLoading={retryingOpening}
            onPress={async () => {
              setRetryingOpening(true);
              await Promise.all([opening.reload(), priority.error ? priority.reload() : undefined]);
              setRetryingOpening(false);
              setOpeningFailureVisible(false);
            }}
          >
            {t("resource.playbackPolicy.retryRules")}
          </Button>
          <Button
            onPress={() => {
              setOpeningFailureVisible(false);
              playInBrowser();
            }}
          >
            {t("resource.openingRules.browser")}
          </Button>
          <Button
            onPress={() => {
              setOpeningFailureVisible(false);
              choosePlayback(undefined, t("resource.playbackPolicy.rulesUnavailable"));
            }}
          >
            {t("resource.playback.chooseMethod")}
          </Button>
        </div>
      </Modal>
      <Modal
        footer={false}
        size="md"
        title={t("resource.playbackActions.discoveryFailed")}
        visible={discoveryFailureVisible}
        onClose={() => setDiscoveryFailureVisible(false)}
      >
        <p className="text-sm text-foreground-500">
          {t("resource.playbackActions.discoveryFailureHint")}
        </p>
        <div className="my-3 flex max-h-52 flex-col gap-2 overflow-y-auto">
          {failedGroups.map((group) => (
            <div key={group.origin} className="rounded-lg bg-warning-50 p-3 text-sm">
              <div className="font-medium">{t(`resource.source.${DataOrigin[group.origin]}`)}</div>
              <p className="mt-1 whitespace-pre-wrap break-words text-foreground-500">
                {group.error || t("resource.playbackActions.discoveryUnknownError")}
              </p>
            </div>
          ))}
        </div>
        <Button
          color="primary"
          onPress={() => {
            failedGroups.forEach((group) => resolution.triggerDiscovery(group.origin));
            setDiscoveryFailureVisible(false);
          }}
        >
          {t("resource.playbackActions.retryDiscovery")}
        </Button>
      </Modal>
      <Modal
        footer={false}
        size="md"
        title={t("resource.playback.selectVideo")}
        visible={videoSelectionVisible}
        onClose={() => setVideoSelectionVisible(false)}
      >
        <p className="pb-2 text-xs text-foreground-500">
          {t("resource.playback.videoCount", { count: videoItems.length })}
        </p>
        <div className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto">
          {videoItems.slice(0, visibleVideoCount).map((item) => (
            <Button
              key={item.key}
              fullWidth
              className="h-auto justify-start gap-2 px-2 py-2 text-left"
              size="sm"
              variant="flat"
              onPress={() => {
                setVideoSelectionVisible(false);
                choosePlayback(item);
              }}
            >
              <VideoCameraOutlined className="shrink-0 text-base" />
              <span className="min-w-0 break-all">
                {item.displayName ?? item.key.split(/[/\\]/).pop()}
              </span>
            </Button>
          ))}
          {visibleVideoCount < videoItems.length && (
            <Button
              size="sm"
              variant="light"
              onPress={() => setVisibleVideoCount((count) => count + VideoSelectionPageSize)}
            >
              {t("resource.playback.loadMoreVideos")}
            </Button>
          )}
        </div>
      </Modal>
      <Modal
        footer={false}
        size={"lg"}
        title={t<string>(
          isFileSystemModal
            ? "resource.playControl.modal.selectFileTitle"
            : "resource.playbackActions.selectSource",
        )}
        visible={modalVisible}
        onClose={() => {
          setModalVisible(false);
          setModalSource(null);
          setModalPlaybackOverride(undefined);
        }}
      >
        {/* FileSystem source: directory-grouped file list */}
        {isFileSystemModal && (
          <div className={"flex flex-col gap-2 pb-2 overflow-y-auto max-h-[60vh]"}>
            {dirs?.map((d) => {
              return (
                <div key={d.relativePath}>
                  {dirs.length > 1 && (
                    <div className={"flex items-center"}>
                      <FolderOutlined className={"text-base"} />
                      <Chip radius={"sm"} size={"sm"} variant={"light"}>
                        {d.relativePath}
                      </Chip>
                    </div>
                  )}
                  <div className={"flex gap-1 flex-col"}>
                    {d.groups.map((g) => {
                      const showCount = g.showAll
                        ? g.files.length
                        : Math.min(DefaultVisibleFileCount, g.files.length);

                      return (
                        <div key={g.extension} className={"flex flex-wrap items-center gap-1"}>
                          {d.groups.length > 1 && (
                            <Chip radius={"sm"} size={"sm"} variant={"flat"}>
                              {g.extension}
                            </Chip>
                          )}
                          {g.files.slice(0, showCount).map((file) => {
                            return (
                              <Button
                                key={file.path}
                                className={"whitespace-break-spaces py-2 h-auto text-left"}
                                radius={"sm"}
                                size={"sm"}
                                onPress={() => {
                                  playItem(
                                    { origin: DataOrigin.FileSystem, key: file.path },
                                    modalPlaybackOverride,
                                  );
                                  setModalVisible(false);
                                }}
                              >
                                <PlayCircleOutlined className={"text-base"} />
                                <span className={"break-all overflow-hidden text-ellipsis"}>
                                  {file.name}
                                </span>
                              </Button>
                            );
                          })}
                          {g.files.length > DefaultVisibleFileCount && !g.showAll && (
                            <Button
                              color={"primary"}
                              size={"sm"}
                              variant={"light"}
                              onPress={() => {
                                g.showAll = true;
                                setDirs([...dirs]);
                              }}
                            >
                              {t<string>("resource.playControl.modal.showAllFiles", {
                                count: g.files.length,
                              })}
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Non-FileSystem source items */}
        {!isFileSystemModal && (
          <div className={"flex flex-wrap gap-1 pb-2 overflow-y-auto max-h-[60vh]"}>
            {modalItems.map((item) => (
              <Button
                key={`${item.origin}-${item.key}`}
                className={"whitespace-break-spaces py-2 h-auto text-left"}
                radius={"sm"}
                size={"sm"}
                onPress={() => playItem(item)}
              >
                <PlayCircleOutlined className={"text-base"} />
                <span className={"break-all overflow-hidden text-ellipsis"}>
                  {item.displayName ?? item.key}
                </span>
              </Button>
            ))}
          </div>
        )}

        {!resourceUiOptions?.autoSelectFirstPlayableFile && modalItems.length > 1 && (
          <div className={"pt-3 border-t mt-3"}>
            <Button
              color={"primary"}
              size={"sm"}
              variant={"flat"}
              onPress={async () => {
                await uiOptionsStore.patch({
                  resource: {
                    ...resourceUiOptions,
                    autoSelectFirstPlayableFile: true,
                  },
                });
                setModalVisible(false);
                toast.success(t<string>("resource.playControl.toast.autoSelectEnabled"));
              }}
            >
              {t<string>("resource.playControl.modal.autoSelectFirstFile")}
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
});

PlayControl.displayName = "PlayControl";

export default PlayControl;
