"use client";

import type { ManagementSource } from "@/features/management/api";
import type {
  MediaLibraryCacheOverview,
  NormalizedCacheOverview,
  UnassociatedCacheOverview,
} from "./cacheApi";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  AiOutlineArrowRight,
  AiOutlineFolderOpen,
  AiOutlineReload,
  AiOutlineSafetyCertificate,
  AiOutlineSearch,
} from "react-icons/ai";
import { LuRefreshCw, LuTrash2 } from "react-icons/lu";

import {
  cacheCountOf,
  clearAllResourceCache,
  clearDeviceExpiredAiCache,
  clearDeviceTemporaryCache,
  clearMediaLibraryCache,
  clearUnassociatedCache,
  fetchDeviceCacheOverview,
  formatBytes,
  isUpdateRequiredError,
  rebuildDeviceCache,
} from "./cacheApi";

import { Card, CardBody, CardHeader, Divider, Spinner, toast } from "@/components/bakaui";
import {
  Button,
  Chip,
  Input,
  Modal,
  PageHeader,
  Progress,
  SegmentedControl,
} from "@/components/bakaui-next";
import DeviceDot from "@/features/management/DeviceDot";
import { sourceKey } from "@/features/management/api";
import { useManagementSources } from "@/features/management/useManagementSources";
import { quickImportPath } from "@/pages/path-mark-config/quickImport/routes";
import { ResourceCacheType } from "@/sdk/constants";

type ViewDimension = "purpose" | "library" | "device";
type LibraryFilter = "all" | "missing" | "cached";

type DeviceCacheEntry = {
  key: string;
  name: string;
  isLocal: boolean;
  source?: ManagementSource;
  online: boolean;
  loading: boolean;
  error?: string;
  overview?: NormalizedCacheOverview;
};

type ConfirmDialogState = {
  title: string;
  description: string;
  safetyNote: string;
  onConfirm: () => Promise<void>;
};

const LOCAL_KEY = "local";

function isRemoteOnline(source: ManagementSource) {
  return source.available && !source.metadata?.denied && !!source.libraryEpoch;
}

function pct(cached: number, total: number) {
  if (total <= 0) return 0;

  return Math.min(100, Math.round((cached / total) * 100));
}

const CachePage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const management = useManagementSources();

  const [selectedDevice, setSelectedDevice] = useState<string>("all");
  const [view, setView] = useState<ViewDimension>("purpose");
  const [libraryQuery, setLibraryQuery] = useState("");
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>("all");
  const [localOverview, setLocalOverview] = useState<NormalizedCacheOverview>();
  const [localLoading, setLocalLoading] = useState(true);
  const [localError, setLocalError] = useState<string>();
  const [remoteStates, setRemoteStates] = useState<
    Record<string, { overview?: NormalizedCacheOverview; loading: boolean; error?: string }>
  >({});
  const [reloading, setReloading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>();

  const localSource = useMemo(
    () => management.sources.find((source) => source.isLocal),
    [management.sources],
  );
  const remoteSources = useMemo(
    () => management.sources.filter((source) => !source.isLocal),
    [management.sources],
  );
  const hasPeers = remoteSources.length > 0;
  const remoteSignature = useMemo(
    () =>
      JSON.stringify(
        remoteSources.map((source) => [
          source.serverId,
          source.libraryEpoch,
          isRemoteOnline(source),
        ]),
      ),
    [remoteSources],
  );
  const remoteSourcesRef = useRef(remoteSources);

  remoteSourcesRef.current = remoteSources;

  const loadLocal = useCallback(async (forceStorageRefresh = false, signal?: AbortSignal) => {
    setLocalLoading((prev) => prev || forceStorageRefresh);
    setLocalError(undefined);
    try {
      const overview = await fetchDeviceCacheOverview(undefined, forceStorageRefresh, signal);

      if (!signal?.aborted) {
        setLocalOverview(overview);
      }
    } catch (error) {
      if (!signal?.aborted) {
        setLocalError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (!signal?.aborted) {
        setLocalLoading(false);
      }
    }
  }, []);

  const loadSingleRemote = useCallback(
    async (source: ManagementSource, forceStorageRefresh = false, signal?: AbortSignal) => {
      const key = sourceKey(source);

      if (!isRemoteOnline(source)) {
        setRemoteStates((prev) => ({
          ...prev,
          [key]: { loading: false, overview: undefined, error: undefined },
        }));

        return;
      }

      setRemoteStates((prev) => ({
        ...prev,
        [key]: { ...prev[key], loading: true, error: undefined },
      }));

      try {
        const overview = await fetchDeviceCacheOverview(source, forceStorageRefresh, signal);

        if (!signal?.aborted) {
          setRemoteStates((prev) => ({
            ...prev,
            [key]: { overview, loading: false, error: undefined },
          }));
        }
      } catch (error) {
        if (!signal?.aborted) {
          setRemoteStates((prev) => ({
            ...prev,
            [key]: {
              overview: prev[key]?.overview,
              loading: false,
              error: error instanceof Error ? error.message : String(error),
            },
          }));
        }
      }
    },
    [],
  );

  const loadAllDevices = useCallback(
    async (forceStorageRefresh = false, signal?: AbortSignal) => {
      setReloading(true);
      try {
        const remotes = remoteSourcesRef.current;

        await Promise.all([
          loadLocal(forceStorageRefresh, signal),
          ...remotes.map((source) => loadSingleRemote(source, forceStorageRefresh, signal)),
        ]);
      } finally {
        if (!signal?.aborted) {
          setReloading(false);
        }
      }
    },
    [loadLocal, loadSingleRemote],
  );

  // Initial local load (never blocked on management sources).
  useEffect(() => {
    const controller = new AbortController();

    void loadLocal(false, controller.signal);

    return () => controller.abort();
  }, [loadLocal]);

  // Fetch online remote paired devices whenever the device roster or availability changes.
  useEffect(() => {
    const controller = new AbortController();
    const remotes = remoteSourcesRef.current;

    for (const source of remotes) {
      void loadSingleRemote(source, false, controller.signal);
    }

    return () => controller.abort();
  }, [remoteSignature, loadSingleRemote]);

  const devices = useMemo<DeviceCacheEntry[]>(() => {
    const localName = localSource?.name
      ? `${t<string>("cache.label.thisDevice")} · ${localSource.name}`
      : t<string>("cache.label.thisDevice");

    const localEntry: DeviceCacheEntry = {
      key: LOCAL_KEY,
      name: localName,
      isLocal: true,
      source: localSource,
      online: true,
      loading: localLoading,
      error: localError,
      overview: localOverview,
    };

    const remoteEntries: DeviceCacheEntry[] = remoteSources.map((source) => {
      const key = sourceKey(source);
      const state = remoteStates[key];

      return {
        key,
        name: source.name || source.serverId.slice(0, 8),
        isLocal: false,
        source,
        online: isRemoteOnline(source),
        loading: state?.loading ?? isRemoteOnline(source),
        error: state?.error,
        overview: state?.overview,
      };
    });

    return [localEntry, ...remoteEntries];
  }, [localSource, localLoading, localError, localOverview, remoteSources, remoteStates, t]);

  // Reset selected device if a paired device was removed.
  useEffect(() => {
    if (selectedDevice !== "all" && !devices.some((device) => device.key === selectedDevice)) {
      setSelectedDevice("all");
    }
  }, [devices, selectedDevice]);

  // Reset device comparison view if there are no paired devices.
  useEffect(() => {
    if (!hasPeers && view === "device") {
      setView("purpose");
    }
  }, [hasPeers, view]);

  const inScopeDevices = useMemo(
    () =>
      selectedDevice === "all"
        ? devices
        : devices.filter((device) => device.key === selectedDevice),
    [devices, selectedDevice],
  );

  const onlineInScope = useMemo(
    () => inScopeDevices.filter((device) => device.online && !!device.overview),
    [inScopeDevices],
  );

  const unavailableInScope = useMemo(
    () => inScopeDevices.filter((device) => !device.online || !!device.error),
    [inScopeDevices],
  );

  const onlineTotalCount = useMemo(
    () => devices.filter((device) => device.online).length,
    [devices],
  );

  const summary = useMemo(() => {
    let totalResources = 0;
    let coverCached = 0;
    let playableCached = 0;
    let coverBytes = 0;
    let tempBytes = 0;
    let tempFiles = 0;
    let enhancerBytes = 0;
    let browserBytes = 0;
    let federationBytes = 0;
    let aiTotal = 0;
    let aiExpired = 0;
    let anyStorage = false;
    let anyAi = false;

    for (const device of onlineInScope) {
      const ov = device.overview!;

      totalResources += ov.totalResourceCount;
      coverCached += ov.coverCachedCount;
      playableCached += ov.playableCachedCount;
      if (ov.storage) {
        anyStorage = true;
        coverBytes += ov.storage.coverBytes;
        tempBytes += ov.storage.temporaryBytes;
        tempFiles += ov.storage.temporaryFileCount;
        enhancerBytes += ov.storage.enhancerBytes;
        browserBytes += ov.storage.browserBytes;
        federationBytes += ov.storage.federationBytes;
      }
      if (ov.aiCache) {
        anyAi = true;
        aiTotal += ov.aiCache.totalCount;
        aiExpired += ov.aiCache.expiredCount;
      }
    }

    return {
      totalResources,
      coverCached,
      playableCached,
      missingCovers: Math.max(0, totalResources - coverCached),
      missingPlayable: Math.max(0, totalResources - playableCached),
      coverPct: pct(coverCached, totalResources),
      playablePct: pct(playableCached, totalResources),
      coverBytes,
      tempBytes,
      tempFiles,
      clearableBytes: coverBytes + tempBytes,
      otherBytes: enhancerBytes + browserBytes + federationBytes,
      enhancerBytes,
      browserBytes,
      federationBytes,
      aiTotal,
      aiExpired,
      anyStorage,
      anyAi,
    };
  }, [onlineInScope]);

  const runAcrossDevices = useCallback(
    async (
      targets: DeviceCacheEntry[],
      action: (device: DeviceCacheEntry) => Promise<void>,
      successMessage: string,
      forceStorageRefresh = false,
    ) => {
      if (targets.length === 0) return;
      setBusyAction(true);
      const failedNames: string[] = [];

      try {
        await Promise.all(
          targets.map(async (device) => {
            try {
              await action(device);
            } catch (error) {
              if (isUpdateRequiredError(error)) {
                toast.warning(t<string>("cache.toast.updateRequired", { device: device.name }));
              }
              failedNames.push(device.name);
            }
          }),
        );

        await Promise.all(
          targets.map((device) =>
            device.isLocal
              ? loadLocal(forceStorageRefresh)
              : device.source
                ? loadSingleRemote(device.source, forceStorageRefresh)
                : Promise.resolve(),
          ),
        );

        if (failedNames.length === 0) {
          toast.success(successMessage);
        } else {
          toast.warning(
            t<string>("cache.toast.partialError", { devices: failedNames.join("、") }),
          );
        }
      } finally {
        setBusyAction(false);
      }
    },
    [loadLocal, loadSingleRemote, t],
  );

  const handleRebuild = (targets: DeviceCacheEntry[]) => {
    void runAcrossDevices(
      targets,
      (device) => rebuildDeviceCache(device.isLocal ? undefined : device.source),
      t<string>("cache.toast.rebuildStarted"),
      false,
    );
  };

  const requestClearDeviceResourceCache = (device: DeviceCacheEntry, type: ResourceCacheType) => {
    const isCover = type === ResourceCacheType.Covers;
    const count = isCover
      ? (device.overview?.coverCachedCount ?? 0)
      : (device.overview?.playableCachedCount ?? 0);

    setConfirmDialog({
      title: t<string>(
        isCover
          ? "cache.confirm.clearDeviceCoversTitle"
          : "cache.confirm.clearDevicePlayableTitle",
        { device: device.name },
      ),
      description: t<string>(
        isCover ? "cache.confirm.clearDeviceCoversDesc" : "cache.confirm.clearDevicePlayableDesc",
        { count },
      ),
      safetyNote: t<string>("cache.confirm.safeGuarantee"),
      onConfirm: async () => {
        await runAcrossDevices(
          [device],
          (target) => clearAllResourceCache(target.isLocal ? undefined : target.source, type),
          t<string>("cache.toast.cleared"),
          isCover,
        );
      },
    });
  };

  const requestClearScopeResourceCache = (type: ResourceCacheType) => {
    const isCover = type === ResourceCacheType.Covers;
    const targets = onlineInScope.filter((device) =>
      isCover
        ? (device.overview?.coverCachedCount ?? 0) > 0 ||
          (device.overview?.storage?.coverBytes ?? 0) > 0
        : (device.overview?.playableCachedCount ?? 0) > 0,
    );

    if (targets.length === 0) return;

    setConfirmDialog({
      title: t<string>(
        isCover ? "cache.confirm.clearScopeCoversTitle" : "cache.confirm.clearScopePlayableTitle",
      ),
      description: t<string>("cache.confirm.clearScopeDesc", {
        devices: targets.map((device) => device.name).join("、"),
      }),
      safetyNote: t<string>("cache.confirm.safeGuarantee"),
      onConfirm: async () => {
        await runAcrossDevices(
          targets,
          (target) => clearAllResourceCache(target.isLocal ? undefined : target.source, type),
          t<string>("cache.toast.cleared"),
          isCover,
        );
      },
    });
  };

  const requestClearTemp = (targets: DeviceCacheEntry[]) => {
    const activeTargets = targets.filter(
      (device) => (device.overview?.storage?.temporaryBytes ?? 0) > 0,
    );

    if (activeTargets.length === 0) return;

    const totalBytes = activeTargets.reduce(
      (sum, device) => sum + (device.overview?.storage?.temporaryBytes ?? 0),
      0,
    );
    const totalFiles = activeTargets.reduce(
      (sum, device) => sum + (device.overview?.storage?.temporaryFileCount ?? 0),
      0,
    );
    const single = activeTargets.length === 1 ? activeTargets[0] : undefined;

    setConfirmDialog({
      title: single
        ? t<string>("cache.confirm.clearDeviceTempTitle", { device: single.name })
        : t<string>("cache.confirm.clearTempAllTitle"),
      description: single
        ? t<string>("cache.confirm.clearDeviceTempDesc", {
            files: totalFiles,
            size: formatBytes(totalBytes),
          })
        : t<string>("cache.confirm.clearTempAllDesc", {
            devices: activeTargets.map((device) => device.name).join("、"),
            size: formatBytes(totalBytes),
          }),
      safetyNote: t<string>("cache.confirm.tempSafeGuarantee"),
      onConfirm: async () => {
        let deletedFiles = 0;
        let freedBytes = 0;

        await runAcrossDevices(
          activeTargets,
          async (target) => {
            const result = await clearDeviceTemporaryCache(
              target.isLocal ? undefined : target.source,
            );

            deletedFiles += result?.deletedFileCount ?? 0;
            freedBytes += result?.freedBytes ?? 0;
          },
          t<string>("cache.toast.tempCleared", {
            files: deletedFiles || totalFiles,
            size: formatBytes(freedBytes || totalBytes),
          }),
          true,
        );
      },
    });
  };

  const handleClearExpiredAi = () => {
    const targets = onlineInScope.filter((device) => (device.overview?.aiCache?.expiredCount ?? 0) > 0);

    if (targets.length === 0) return;

    void runAcrossDevices(
      targets,
      (target) => clearDeviceExpiredAiCache(target.isLocal ? undefined : target.source),
      t<string>("cache.toast.aiExpiredCleared"),
      false,
    );
  };

  const requestClearLibraryCache = (
    device: DeviceCacheEntry,
    library:
      | { kind: "library"; data: MediaLibraryCacheOverview }
      | { kind: "unassociated"; data: UnassociatedCacheOverview },
    type: ResourceCacheType,
  ) => {
    const libraryName =
      library.kind === "library"
        ? library.data.mediaLibraryName
        : t<string>("cache.label.unassociatedResources");
    const count = cacheCountOf(library.data.resourceCacheCountMap, type);
    const typeLabel = t<string>(
      `cache.resourceCacheType.${ResourceCacheType[type].toLowerCase()}`,
    );

    setConfirmDialog({
      title: t<string>("cache.confirm.clearLibraryTitle", {
        library: libraryName,
        type: typeLabel,
      }),
      description: t<string>("cache.confirm.clearLibraryDesc", {
        device: device.name,
        count,
      }),
      safetyNote: t<string>("cache.confirm.safeGuarantee"),
      onConfirm: async () => {
        await runAcrossDevices(
          [device],
          (target) =>
            library.kind === "library"
              ? clearMediaLibraryCache(
                  target.isLocal ? undefined : target.source,
                  library.data.mediaLibraryId,
                  type,
                )
              : clearUnassociatedCache(target.isLocal ? undefined : target.source, type),
          t<string>("cache.toast.cleared"),
          type === ResourceCacheType.Covers,
        );
      },
    });
  };

  const libraryRows = useMemo(() => {
    const needle = libraryQuery.trim().toLowerCase();
    const items: Array<{
      key: string;
      device: DeviceCacheEntry;
      name: string;
      unassociated: boolean;
      resourceCount: number;
      covers: number;
      playable: number;
      payload:
        | { kind: "library"; data: MediaLibraryCacheOverview }
        | { kind: "unassociated"; data: UnassociatedCacheOverview };
    }> = [];

    for (const device of onlineInScope) {
      const ov = device.overview!;

      for (const lib of ov.mediaLibraryCaches) {
        const covers = cacheCountOf(lib.resourceCacheCountMap, ResourceCacheType.Covers);
        const playable = cacheCountOf(lib.resourceCacheCountMap, ResourceCacheType.PlayableFiles);
        const missing =
          Math.max(0, lib.resourceCount - covers) + Math.max(0, lib.resourceCount - playable);

        if (needle && !`${lib.mediaLibraryName} ${device.name}`.toLowerCase().includes(needle))
          continue;
        if (libraryFilter === "missing" && missing === 0) continue;
        if (libraryFilter === "cached" && covers === 0 && playable === 0) continue;

        items.push({
          key: `${device.key}:lib:${lib.mediaLibraryId}`,
          device,
          name: lib.mediaLibraryName,
          unassociated: false,
          resourceCount: lib.resourceCount,
          covers,
          playable,
          payload: { kind: "library", data: lib },
        });
      }

      if (ov.unassociatedCaches && ov.unassociatedCaches.resourceCount > 0) {
        const name = t<string>("cache.label.unassociatedResources");
        const covers = cacheCountOf(
          ov.unassociatedCaches.resourceCacheCountMap,
          ResourceCacheType.Covers,
        );
        const playable = cacheCountOf(
          ov.unassociatedCaches.resourceCacheCountMap,
          ResourceCacheType.PlayableFiles,
        );
        const missing =
          Math.max(0, ov.unassociatedCaches.resourceCount - covers) +
          Math.max(0, ov.unassociatedCaches.resourceCount - playable);

        if (!needle || `${name} ${device.name}`.toLowerCase().includes(needle)) {
          const passes =
            libraryFilter === "all" ||
            (libraryFilter === "missing" && missing > 0) ||
            (libraryFilter === "cached" && (covers > 0 || playable > 0));

          if (passes) {
            items.push({
              key: `${device.key}:unassociated`,
              device,
              name,
              unassociated: true,
              resourceCount: ov.unassociatedCaches.resourceCount,
              covers,
              playable,
              payload: { kind: "unassociated", data: ov.unassociatedCaches },
            });
          }
        }
      }
    }

    return items;
  }, [onlineInScope, libraryQuery, libraryFilter, t]);

  const initialBusy = localLoading && !localOverview && onlineInScope.length === 0;
  const isCompletelyEmpty =
    !initialBusy &&
    onlineInScope.length > 0 &&
    summary.totalResources === 0 &&
    summary.clearableBytes === 0 &&
    summary.aiTotal === 0;

  return (
    <div className="bk-page flex max-w-[1600px] flex-col gap-4">
      <PageHeader
        actions={
          <>
            <Button
              intent="primary"
              isDisabled={onlineInScope.length === 0 || busyAction}
              size="sm"
              startContent={<LuRefreshCw />}
              onPress={() => handleRebuild(onlineInScope)}
            >
              {t<string>("cache.action.rebuildMissing")}
            </Button>
            <Button
              isLoading={reloading}
              size="sm"
              startContent={<AiOutlineReload />}
              onPress={() => {
                management.refresh();
                void loadAllDevices(true).then(() => {
                  toast.success(t<string>("cache.toast.refreshed"));
                });
              }}
            >
              {t<string>("cache.action.refreshStorage")}
            </Button>
          </>
        }
        description={t<string>("cache.description")}
        icon="data"
        title={t<string>("cache.title")}
      />

      {/* Plain-language safety guarantee banner */}
      <div className="flex items-start gap-2.5 rounded-[var(--bk-radius)] border border-success/30 bg-success/10 px-3.5 py-2.5 text-sm text-[var(--bk-text)]">
        <AiOutlineSafetyCertificate
          aria-hidden
          className="mt-0.5 shrink-0 text-lg text-success"
        />
        <span>
          <strong className="text-success">{t<string>("cache.notice.safeTitle")}</strong>
          {t<string>("cache.notice.safeDesc")}
        </span>
      </div>

      {/* Inline multi-device filter pills */}
      {hasPeers && (
        <div
          aria-label={t<string>("management.deviceFilter")}
          className="flex flex-wrap items-center gap-2"
          role="group"
        >
          <Button
            aria-pressed={selectedDevice === "all"}
            intent={selectedDevice === "all" ? "primary" : "secondary"}
            size="sm"
            onPress={() => setSelectedDevice("all")}
          >
            {t<string>("cache.label.allDevices")} ({onlineTotalCount}/{devices.length})
          </Button>
          {devices.map((device) => (
            <Button
              key={device.key}
              aria-pressed={selectedDevice === device.key}
              intent={selectedDevice === device.key ? "primary" : "secondary"}
              size="sm"
              onPress={() => setSelectedDevice(device.key)}
            >
              {!device.isLocal && device.source && (
                <DeviceDot
                  isSource
                  name={device.source.name}
                  serverId={device.source.serverId}
                />
              )}
              <span className="max-w-44 truncate">{device.name}</span>
              {!device.online && (
                <Chip className="ml-1" tone="warning">
                  {t<string>("cache.label.offline")}
                </Chip>
              )}
            </Button>
          ))}
        </div>
      )}

      {/* Management roster warning (non-blocking for local) */}
      {management.error && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--bk-radius)] border border-warning/30 bg-warning/10 px-3.5 py-2 text-xs text-warning-700"
          role="status"
        >
          <span>{t<string>("cache.device.sourcesError")}</span>
          <Button size="sm" onPress={() => management.refresh()}>
            {t<string>("cache.action.retry")}
          </Button>
        </div>
      )}

      {/* Inline offline / error banners for affected devices */}
      {unavailableInScope.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {unavailableInScope.map((device) => (
            <div
              key={device.key}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--bk-radius)] border border-warning/30 bg-warning/10 px-3.5 py-2 text-xs text-warning-700"
              role="status"
            >
              <span className="flex items-center gap-2">
                {!device.isLocal && device.source && (
                  <DeviceDot
                    isSource
                    name={device.source.name}
                    serverId={device.source.serverId}
                  />
                )}
                <span>
                  {!device.online
                    ? t<string>("cache.device.offlineBanner", { name: device.name })
                    : t<string>("cache.device.loadFailedBanner", {
                        name: device.name,
                        reason: device.error,
                      })}
                </span>
              </span>
              <Button
                size="sm"
                onPress={() => {
                  management.refresh();
                  if (device.isLocal) void loadLocal(false);
                  else if (device.source) void loadSingleRemote(device.source, false);
                }}
              >
                {t<string>("cache.action.retry")}
              </Button>
            </div>
          ))}
        </div>
      )}

      {initialBusy ? (
        <div className="flex min-h-52 items-center justify-center">
          <Spinner size="lg" />
        </div>
      ) : onlineInScope.length === 0 ? (
        <Card className="bk-page-surface" shadow="none">
          <CardBody className="items-center gap-2 py-12 text-center">
            <h2 className="text-base font-semibold text-[var(--bk-ink)]">
              {t<string>("cache.device.offlineEmptyTitle")}
            </h2>
            <p className="max-w-md text-sm text-default-500">
              {t<string>("cache.device.offlineEmptyDesc")}
            </p>
          </CardBody>
        </Card>
      ) : isCompletelyEmpty ? (
        <Card className="bk-page-surface" shadow="none">
          <CardBody className="items-center gap-3 py-12 text-center">
            <AiOutlineFolderOpen aria-hidden className="text-4xl text-default-400" />
            <h2 className="text-base font-semibold text-[var(--bk-ink)]">
              {t<string>("cache.empty.title")}
            </h2>
            <p className="max-w-md text-sm text-default-500">{t<string>("cache.empty.desc")}</p>
            <Button intent="primary" size="sm" onPress={() => navigate(quickImportPath())}>
              {t<string>("cache.empty.action")}
            </Button>
          </CardBody>
        </Card>
      ) : (
        <>
          {/* Summary KPI cards */}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Card className="bk-page-surface" shadow="none">
              <CardBody className="gap-1 p-4">
                <span className="text-xs text-default-500">
                  {t<string>("cache.kpi.clearableBytes")}
                </span>
                <span className="text-2xl font-bold tabular-nums text-[var(--bk-ink)]">
                  {summary.anyStorage ? formatBytes(summary.clearableBytes) : "—"}
                </span>
                <span className="text-xs text-default-500 tabular-nums">
                  {summary.anyStorage
                    ? t<string>("cache.kpi.clearableBytesSub", {
                        covers: formatBytes(summary.coverBytes),
                        temp: formatBytes(summary.tempBytes),
                      })
                    : t<string>("cache.label.notAvailable")}
                </span>
              </CardBody>
            </Card>

            <Card className="bk-page-surface" shadow="none">
              <CardBody className="gap-1 p-4">
                <span className="text-xs text-default-500">
                  {t<string>("cache.kpi.coverCoverage")}
                </span>
                <span className="text-2xl font-bold tabular-nums text-[var(--bk-ink)]">
                  {summary.coverPct}%
                </span>
                <span className="text-xs text-default-500 tabular-nums">
                  {t<string>("cache.kpi.coverCoverageSub", {
                    cached: summary.coverCached.toLocaleString(),
                    total: summary.totalResources.toLocaleString(),
                  })}
                  {summary.missingCovers > 0
                    ? ` (${t<string>("cache.label.missingCount", { count: summary.missingCovers })})`
                    : ""}
                </span>
              </CardBody>
            </Card>

            <Card className="bk-page-surface" shadow="none">
              <CardBody className="gap-1 p-4">
                <span className="text-xs text-default-500">
                  {t<string>("cache.kpi.playableCoverage")}
                </span>
                <span className="text-2xl font-bold tabular-nums text-[var(--bk-ink)]">
                  {summary.playablePct}%
                </span>
                <span className="text-xs text-default-500 tabular-nums">
                  {t<string>("cache.kpi.playableCoverageSub", {
                    cached: summary.playableCached.toLocaleString(),
                    total: summary.totalResources.toLocaleString(),
                  })}
                </span>
              </CardBody>
            </Card>

            <Card className="bk-page-surface" shadow="none">
              <CardBody className="gap-1 p-4">
                <span className="text-xs text-default-500">{t<string>("cache.kpi.aiCache")}</span>
                <span className="text-2xl font-bold tabular-nums text-[var(--bk-ink)]">
                  {summary.anyAi
                    ? t<string>("cache.label.entriesCount", { count: summary.aiTotal })
                    : "—"}
                </span>
                <span className="text-xs text-default-500 tabular-nums">
                  {summary.anyAi
                    ? summary.aiExpired > 0
                      ? t<string>("cache.kpi.aiCacheExpiredSub", { expired: summary.aiExpired })
                      : t<string>("cache.kpi.aiCacheCleanSub")
                    : t<string>("cache.label.notAvailable")}
                </span>
              </CardBody>
            </Card>
          </div>

          {/* View dimension switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              label={t<string>("cache.view.label")}
              options={[
                { value: "purpose", label: t<string>("cache.view.purpose") },
                { value: "library", label: t<string>("cache.view.library") },
                ...(hasPeers ? [{ value: "device", label: t<string>("cache.view.device") }] : []),
              ]}
              value={view}
              onValueChange={(next) => setView(next as ViewDimension)}
            />
            {hasPeers && (
              <span className="text-xs text-default-500">
                {selectedDevice === "all"
                  ? t<string>("cache.label.deviceScopeSummary", { count: onlineInScope.length })
                  : t<string>("cache.label.singleDeviceScope", {
                      name: onlineInScope[0]?.name ?? "",
                    })}
              </span>
            )}
          </div>

          {/* VIEW 1: By Purpose */}
          {view === "purpose" && (
            <>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {/* Covers & Thumbnails */}
                <Card className="bk-page-surface" shadow="none">
                  <CardHeader className="flex-col items-start gap-1 pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-[var(--bk-ink)]">
                        {t<string>("cache.purpose.covers.title")}
                      </h2>
                      {summary.anyStorage && (
                        <Chip tone="violet">{formatBytes(summary.coverBytes)}</Chip>
                      )}
                      {onlineInScope.some((d) => d.overview?.disableCoverCache) && (
                        <Chip tone="warning">{t<string>("cache.label.disabledInSettings")}</Chip>
                      )}
                    </div>
                    <p className="text-xs text-default-500">
                      {t<string>("cache.purpose.covers.desc")}
                    </p>
                  </CardHeader>
                  <CardBody className="gap-3 pt-1">
                    <div className="flex flex-col gap-1">
                      <div className="flex justify-between text-xs text-default-500 tabular-nums">
                        <span>
                          {t<string>("cache.kpi.coverCoverageSub", {
                            cached: summary.coverCached.toLocaleString(),
                            total: summary.totalResources.toLocaleString(),
                          })}
                        </span>
                        <span>{summary.coverPct}%</span>
                      </div>
                      <Progress
                        aria-label={t<string>("cache.purpose.covers.title")}
                        value={summary.coverPct}
                      />
                    </div>

                    {onlineInScope.length > 0 && (
                      <div className="flex flex-col gap-1.5 rounded-[var(--bk-radius-sm)] bg-[var(--bk-raised)] p-2.5">
                        {onlineInScope.map((device) => {
                          const ov = device.overview!;

                          return (
                            <div
                              key={device.key}
                              className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
                            >
                              <span className="flex items-center gap-1.5 font-medium text-[var(--bk-ink)]">
                                {!device.isLocal && device.source && (
                                  <DeviceDot
                                    isSource
                                    name={device.source.name}
                                    serverId={device.source.serverId}
                                  />
                                )}
                                {device.name}
                              </span>
                              <span className="flex items-center gap-2.5 text-default-500">
                                <span>
                                  {ov.coverCachedCount}/{ov.totalResourceCount}
                                </span>
                                {ov.storage && (
                                  <strong className="text-[var(--bk-ink)]">
                                    {formatBytes(ov.storage.coverBytes)}
                                  </strong>
                                )}
                                <Button
                                  intent="danger"
                                  isDisabled={
                                    busyAction ||
                                    (ov.coverCachedCount === 0 && (ov.storage?.coverBytes ?? 0) === 0)
                                  }
                                  size="sm"
                                  onPress={() =>
                                    requestClearDeviceResourceCache(
                                      device,
                                      ResourceCacheType.Covers,
                                    )
                                  }
                                >
                                  {t<string>("cache.action.clear")}
                                </Button>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="mt-auto flex flex-wrap gap-2 border-t border-[var(--bk-line)] pt-2.5">
                      <Button
                        intent="primary"
                        isDisabled={busyAction || summary.totalResources === 0}
                        size="sm"
                        onPress={() => handleRebuild(onlineInScope)}
                      >
                        {t<string>("cache.action.rebuildCovers", {
                          count: summary.missingCovers,
                        })}
                      </Button>
                      <Button
                        intent="danger"
                        isDisabled={
                          busyAction || (summary.coverCached === 0 && summary.coverBytes === 0)
                        }
                        size="sm"
                        startContent={<LuTrash2 />}
                        onPress={() => requestClearScopeResourceCache(ResourceCacheType.Covers)}
                      >
                        {t<string>("cache.action.clearSelectedCovers")}
                      </Button>
                    </div>
                  </CardBody>
                </Card>

                {/* Playable File Index */}
                <Card className="bk-page-surface" shadow="none">
                  <CardHeader className="flex-col items-start gap-1 pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-[var(--bk-ink)]">
                        {t<string>("cache.purpose.playable.title")}
                      </h2>
                      <Chip tone="success">{t<string>("cache.purpose.playable.badge")}</Chip>
                      {onlineInScope.some((d) => d.overview?.disablePlayableFileCache) && (
                        <Chip tone="warning">{t<string>("cache.label.disabledInSettings")}</Chip>
                      )}
                    </div>
                    <p className="text-xs text-default-500">
                      {t<string>("cache.purpose.playable.desc")}
                    </p>
                  </CardHeader>
                  <CardBody className="gap-3 pt-1">
                    <div className="flex flex-col gap-1">
                      <div className="flex justify-between text-xs text-default-500 tabular-nums">
                        <span>
                          {t<string>("cache.kpi.playableCoverageSub", {
                            cached: summary.playableCached.toLocaleString(),
                            total: summary.totalResources.toLocaleString(),
                          })}
                        </span>
                        <span>{summary.playablePct}%</span>
                      </div>
                      <Progress
                        aria-label={t<string>("cache.purpose.playable.title")}
                        value={summary.playablePct}
                      />
                    </div>

                    <div className="flex flex-col gap-1.5 rounded-[var(--bk-radius-sm)] bg-[var(--bk-raised)] p-2.5">
                      {onlineInScope.map((device) => {
                        const ov = device.overview!;

                        return (
                          <div
                            key={device.key}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
                          >
                            <span className="flex items-center gap-1.5 font-medium text-[var(--bk-ink)]">
                              {!device.isLocal && device.source && (
                                <DeviceDot
                                  isSource
                                  name={device.source.name}
                                  serverId={device.source.serverId}
                                />
                              )}
                              {device.name}
                            </span>
                            <span className="flex items-center gap-2.5 text-default-500">
                              <span>
                                {ov.playableCachedCount}/{ov.totalResourceCount}
                              </span>
                              <Button
                                intent="danger"
                                isDisabled={busyAction || ov.playableCachedCount === 0}
                                size="sm"
                                onPress={() =>
                                  requestClearDeviceResourceCache(
                                    device,
                                    ResourceCacheType.PlayableFiles,
                                  )
                                }
                              >
                                {t<string>("cache.action.clear")}
                              </Button>
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-auto flex flex-wrap gap-2 border-t border-[var(--bk-line)] pt-2.5">
                      <Button
                        isDisabled={busyAction || summary.totalResources === 0}
                        size="sm"
                        onPress={() => handleRebuild(onlineInScope)}
                      >
                        {t<string>("cache.action.rebuildPlayable", {
                          count: summary.missingPlayable,
                        })}
                      </Button>
                      <Button
                        intent="danger"
                        isDisabled={busyAction || summary.playableCached === 0}
                        size="sm"
                        startContent={<LuTrash2 />}
                        onPress={() =>
                          requestClearScopeResourceCache(ResourceCacheType.PlayableFiles)
                        }
                      >
                        {t<string>("cache.action.clearSelectedPlayable")}
                      </Button>
                    </div>
                  </CardBody>
                </Card>

                {/* Temporary Files & System Cache */}
                <Card className="bk-page-surface" shadow="none">
                  <CardHeader className="flex-col items-start gap-1 pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-[var(--bk-ink)]">
                        {t<string>("cache.purpose.temp.title")}
                      </h2>
                      {summary.anyStorage && (
                        <Chip tone="warning">{formatBytes(summary.tempBytes)}</Chip>
                      )}
                    </div>
                    <p className="text-xs text-default-500">
                      {t<string>("cache.purpose.temp.desc")}
                    </p>
                  </CardHeader>
                  <CardBody className="gap-3 pt-1">
                    <div className="flex flex-col gap-1.5 rounded-[var(--bk-radius-sm)] bg-[var(--bk-raised)] p-2.5">
                      {onlineInScope.map((device) => {
                        const storage = device.overview?.storage;

                        return (
                          <div
                            key={device.key}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
                          >
                            <span className="flex items-center gap-1.5 font-medium text-[var(--bk-ink)]">
                              {!device.isLocal && device.source && (
                                <DeviceDot
                                  isSource
                                  name={device.source.name}
                                  serverId={device.source.serverId}
                                />
                              )}
                              {device.name}
                            </span>
                            {storage ? (
                              <span className="flex items-center gap-2.5 text-default-500">
                                <span>
                                  {t<string>("cache.label.filesCount", {
                                    count: storage.temporaryFileCount,
                                  })}
                                </span>
                                <strong className="text-[var(--bk-ink)]">
                                  {formatBytes(storage.temporaryBytes)}
                                </strong>
                                <Button
                                  intent="danger"
                                  isDisabled={busyAction || storage.temporaryBytes === 0}
                                  size="sm"
                                  onPress={() => requestClearTemp([device])}
                                >
                                  {t<string>("cache.action.clear")}
                                </Button>
                              </span>
                            ) : (
                              <Chip tone="neutral">
                                {t<string>("cache.label.updateRequiredShort")}
                              </Chip>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-auto flex flex-wrap gap-2 border-t border-[var(--bk-line)] pt-2.5">
                      <Button
                        intent="danger"
                        isDisabled={busyAction || summary.tempBytes === 0}
                        size="sm"
                        startContent={<LuTrash2 />}
                        onPress={() => requestClearTemp(onlineInScope)}
                      >
                        {t<string>("cache.action.clearTempAll", {
                          size: formatBytes(summary.tempBytes),
                        })}
                      </Button>
                    </div>
                  </CardBody>
                </Card>

                {/* AI Response Cache */}
                <Card className="bk-page-surface" shadow="none">
                  <CardHeader className="flex-col items-start gap-1 pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-[var(--bk-ink)]">
                        {t<string>("cache.purpose.ai.title")}
                      </h2>
                      {summary.anyAi && (
                        <Chip tone="neutral">
                          {t<string>("cache.label.entriesCount", { count: summary.aiTotal })}
                        </Chip>
                      )}
                    </div>
                    <p className="text-xs text-default-500">
                      {t<string>("cache.purpose.ai.desc")}
                    </p>
                  </CardHeader>
                  <CardBody className="gap-3 pt-1">
                    <div className="flex flex-col gap-1.5 rounded-[var(--bk-radius-sm)] bg-[var(--bk-raised)] p-2.5">
                      {onlineInScope.map((device) => {
                        const ai = device.overview?.aiCache;

                        return (
                          <div
                            key={device.key}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
                          >
                            <span className="flex items-center gap-1.5 font-medium text-[var(--bk-ink)]">
                              {!device.isLocal && device.source && (
                                <DeviceDot
                                  isSource
                                  name={device.source.name}
                                  serverId={device.source.serverId}
                                />
                              )}
                              {device.name}
                            </span>
                            {ai ? (
                              <span className="flex items-center gap-2 text-default-500">
                                <span>
                                  {t<string>("cache.label.entriesCount", { count: ai.totalCount })}
                                </span>
                                {ai.expiredCount > 0 ? (
                                  <Chip tone="warning">
                                    {t<string>("cache.label.expiredCount", {
                                      count: ai.expiredCount,
                                    })}
                                  </Chip>
                                ) : (
                                  <Chip tone="success">{t<string>("cache.label.noExpired")}</Chip>
                                )}
                              </span>
                            ) : (
                              <Chip tone="neutral">
                                {t<string>("cache.label.updateRequiredShort")}
                              </Chip>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-auto flex flex-wrap gap-2 border-t border-[var(--bk-line)] pt-2.5">
                      <Button
                        isDisabled={busyAction || summary.aiExpired === 0}
                        size="sm"
                        onPress={handleClearExpiredAi}
                      >
                        {t<string>("cache.action.clearExpiredAi", {
                          count: summary.aiExpired,
                        })}
                      </Button>
                      <Button
                        endContent={<AiOutlineArrowRight />}
                        intent="ghost"
                        size="sm"
                        onPress={() => navigate("/ai/cache")}
                      >
                        {t<string>("cache.action.viewAiDetails")}
                      </Button>
                    </div>
                  </CardBody>
                </Card>
              </div>

              {/* Read-only reference for other AppData categories */}
              {summary.anyStorage && summary.otherBytes > 0 && (
                <details className="bk-page-surface rounded-[var(--bk-radius)] p-4">
                  <summary className="flex cursor-pointer items-center justify-between text-sm font-semibold text-[var(--bk-ink)]">
                    <span>
                      {t<string>("cache.otherStorage.summary", {
                        size: formatBytes(summary.otherBytes),
                      })}
                    </span>
                    <span className="text-xs font-normal text-default-500">
                      {t<string>("cache.otherStorage.expand")}
                    </span>
                  </summary>
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-[var(--bk-radius-sm)] bg-[var(--bk-raised)] p-3">
                      <div className="text-xs text-default-500">
                        {t<string>("cache.otherStorage.enhancer.title")}
                      </div>
                      <div className="mt-1 text-base font-bold tabular-nums text-[var(--bk-ink)]">
                        {formatBytes(summary.enhancerBytes)}
                      </div>
                      <div className="text-xs text-default-500">
                        {t<string>("cache.otherStorage.enhancer.desc")}
                      </div>
                    </div>
                    <div className="rounded-[var(--bk-radius-sm)] bg-[var(--bk-raised)] p-3">
                      <div className="text-xs text-default-500">
                        {t<string>("cache.otherStorage.browser.title")}
                      </div>
                      <div className="mt-1 text-base font-bold tabular-nums text-[var(--bk-ink)]">
                        {formatBytes(summary.browserBytes)}
                      </div>
                      <div className="text-xs text-default-500">
                        {t<string>("cache.otherStorage.browser.desc")}
                      </div>
                    </div>
                    <div className="rounded-[var(--bk-radius-sm)] bg-[var(--bk-raised)] p-3">
                      <div className="text-xs text-default-500">
                        {t<string>("cache.otherStorage.federation.title")}
                      </div>
                      <div className="mt-1 text-base font-bold tabular-nums text-[var(--bk-ink)]">
                        {formatBytes(summary.federationBytes)}
                      </div>
                      <div className="text-xs text-default-500">
                        {t<string>("cache.otherStorage.federation.desc")}
                      </div>
                    </div>
                  </div>
                </details>
              )}
            </>
          )}

          {/* VIEW 2: By Media Library */}
          {view === "library" && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  isClearable
                  aria-label={t<string>("cache.filter.searchPlaceholder")}
                  className="max-w-xs"
                  placeholder={t<string>("cache.filter.searchPlaceholder")}
                  startContent={<AiOutlineSearch className="text-default-400" />}
                  value={libraryQuery}
                  onClear={() => setLibraryQuery("")}
                  onValueChange={setLibraryQuery}
                />
                {(["all", "missing", "cached"] as const).map((filter) => (
                  <Button
                    key={filter}
                    aria-pressed={libraryFilter === filter}
                    intent={libraryFilter === filter ? "primary" : "secondary"}
                    size="sm"
                    onPress={() => setLibraryFilter(filter)}
                  >
                    {t<string>(`cache.filter.${filter}`)}
                  </Button>
                ))}
              </div>

              {libraryRows.length === 0 ? (
                <Card className="bk-page-surface" shadow="none">
                  <CardBody className="py-10 text-center text-sm text-default-500">
                    {t<string>("cache.filter.noMatch")}
                  </CardBody>
                </Card>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,310px),1fr))] gap-3">
                  {libraryRows.map((row) => {
                    const coverPct = pct(row.covers, row.resourceCount);
                    const playPct = pct(row.playable, row.resourceCount);

                    return (
                      <Card key={row.key} className="bk-page-surface" shadow="none">
                        <CardHeader className="justify-between gap-2 bg-[var(--bk-raised)]">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="break-words text-sm font-semibold text-[var(--bk-ink)]">
                                {row.name}
                              </span>
                              {row.unassociated && (
                                <Chip tone="neutral">{t<string>("cache.label.unassociated")}</Chip>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-default-500 tabular-nums">
                              {hasPeers && (
                                <span className="inline-flex items-center gap-1">
                                  {!row.device.isLocal && row.device.source && (
                                    <DeviceDot
                                      isSource
                                      name={row.device.source.name}
                                      serverId={row.device.source.serverId}
                                    />
                                  )}
                                  <span>{row.device.name}</span>
                                  <span>·</span>
                                </span>
                              )}
                              <span>
                                {t<string>("cache.label.resourceTotal", {
                                  count: row.resourceCount,
                                })}
                              </span>
                            </div>
                          </div>
                          <Button
                            isDisabled={busyAction || row.resourceCount === 0}
                            size="sm"
                            onPress={() => handleRebuild([row.device])}
                          >
                            {t<string>("cache.action.rebuildShort")}
                          </Button>
                        </CardHeader>
                        <Divider />
                        <CardBody className="gap-3">
                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                              <span>
                                {t<string>("cache.resourceCacheType.covers")}{" "}
                                <strong>
                                  {row.covers}/{row.resourceCount}
                                </strong>
                              </span>
                              <Button
                                intent="danger"
                                isDisabled={busyAction || row.covers === 0}
                                size="sm"
                                onPress={() =>
                                  requestClearLibraryCache(
                                    row.device,
                                    row.payload,
                                    ResourceCacheType.Covers,
                                  )
                                }
                              >
                                {t<string>("cache.action.clear")}
                              </Button>
                            </div>
                            <Progress
                              aria-label={t<string>("cache.resourceCacheType.covers")}
                              value={coverPct}
                            />
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                              <span>
                                {t<string>("cache.resourceCacheType.playablefiles")}{" "}
                                <strong>
                                  {row.playable}/{row.resourceCount}
                                </strong>
                              </span>
                              <Button
                                intent="danger"
                                isDisabled={busyAction || row.playable === 0}
                                size="sm"
                                onPress={() =>
                                  requestClearLibraryCache(
                                    row.device,
                                    row.payload,
                                    ResourceCacheType.PlayableFiles,
                                  )
                                }
                              >
                                {t<string>("cache.action.clear")}
                              </Button>
                            </div>
                            <Progress
                              aria-label={t<string>("cache.resourceCacheType.playablefiles")}
                              value={playPct}
                            />
                          </div>
                        </CardBody>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* VIEW 3: By Device Comparison */}
          {view === "device" && hasPeers && (
            <div className="flex flex-col gap-3">
              {(() => {
                const maxBytes = Math.max(
                  1,
                  ...onlineInScope.map((d) => {
                    const s = d.overview?.storage;

                    return s
                      ? s.coverBytes +
                          s.temporaryBytes +
                          s.enhancerBytes +
                          s.browserBytes +
                          s.federationBytes
                      : 0;
                  }),
                );

                return onlineInScope.map((device) => {
                  const ov = device.overview!;
                  const s = ov.storage;
                  const other = s ? s.enhancerBytes + s.browserBytes + s.federationBytes : 0;
                  const total = s ? s.coverBytes + s.temporaryBytes + other : 0;

                  return (
                    <Card key={device.key} className="bk-page-surface" shadow="none">
                      <CardBody className="gap-3 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {!device.isLocal && device.source && (
                              <DeviceDot
                                isSource
                                name={device.source.name}
                                serverId={device.source.serverId}
                              />
                            )}
                            <strong className="text-sm text-[var(--bk-ink)]">{device.name}</strong>
                            <Chip tone="success">{t<string>("cache.label.online")}</Chip>
                            {!device.isLocal && (
                              <Chip tone="violet">{t<string>("cache.label.remoteManaged")}</Chip>
                            )}
                          </div>
                          {s && (
                            <span className="text-sm font-bold tabular-nums text-[var(--bk-ink)]">
                              {t<string>("cache.device.totalUsage", { size: formatBytes(total) })}
                            </span>
                          )}
                        </div>

                        {s && (
                          <div className="flex h-2.5 overflow-hidden rounded-full bg-[var(--bk-raised)]">
                            <div
                              className="bg-[var(--bk-violet)]"
                              style={{ width: `${(s.coverBytes / maxBytes) * 100}%` }}
                            />
                            <div
                              className="bg-warning"
                              style={{ width: `${(s.temporaryBytes / maxBytes) * 100}%` }}
                            />
                            <div
                              className="bg-default-400"
                              style={{ width: `${(other / maxBytes) * 100}%` }}
                            />
                          </div>
                        )}

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-default-500 tabular-nums">
                          <span>
                            {t<string>("cache.device.legendCovers", {
                              size: s ? formatBytes(s.coverBytes) : "—",
                              cached: ov.coverCachedCount,
                              total: ov.totalResourceCount,
                            })}
                          </span>
                          {s && (
                            <>
                              <span>
                                {t<string>("cache.device.legendTemp", {
                                  size: formatBytes(s.temporaryBytes),
                                })}
                              </span>
                              <span>
                                {t<string>("cache.device.legendOther", {
                                  size: formatBytes(other),
                                })}
                              </span>
                            </>
                          )}
                          {ov.aiCache && (
                            <span>
                              {t<string>("cache.device.legendAi", {
                                total: ov.aiCache.totalCount,
                                expired: ov.aiCache.expiredCount,
                              })}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            onPress={() => {
                              setSelectedDevice(device.key);
                              setView("library");
                            }}
                          >
                            {t<string>("cache.device.viewByLibrary")}
                          </Button>
                          {s && (
                            <Button
                              intent="danger"
                              isDisabled={busyAction || s.temporaryBytes === 0}
                              size="sm"
                              onPress={() => requestClearTemp([device])}
                            >
                              {t<string>("cache.action.clearTempShort")}
                            </Button>
                          )}
                          <Button
                            intent="danger"
                            isDisabled={
                              busyAction ||
                              (ov.coverCachedCount === 0 && (s?.coverBytes ?? 0) === 0)
                            }
                            size="sm"
                            onPress={() =>
                              requestClearDeviceResourceCache(device, ResourceCacheType.Covers)
                            }
                          >
                            {t<string>("cache.action.clearCoversShort")}
                          </Button>
                        </div>
                      </CardBody>
                    </Card>
                  );
                });
              })()}
            </div>
          )}
        </>
      )}

      {/* Confirmation dialog before any cache clear */}
      <Modal
        confirmIntent="danger"
        confirmLabel={t<string>("cache.action.confirmClear")}
        isOpen={!!confirmDialog}
        title={confirmDialog?.title ?? ""}
        onClose={() => setConfirmDialog(undefined)}
        onConfirm={async () => {
          if (!confirmDialog) return;
          await confirmDialog.onConfirm();
        }}
      >
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-[var(--bk-text)]">{confirmDialog?.description}</p>
          <div className="rounded-[var(--bk-radius-sm)] bg-success/10 px-3 py-2 text-xs text-success">
            {confirmDialog?.safetyNote}
          </div>
        </div>
      </Modal>
    </div>
  );
};

CachePage.displayName = "CachePage";

export default CachePage;
