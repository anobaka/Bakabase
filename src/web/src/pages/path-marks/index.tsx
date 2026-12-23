"use client";

import type { SyntheticEvent } from "react";
import type { ExplorerEntry } from "@/components/FileExplorer";
import type { ManagementSource } from "@/features/management/api";
import type { PathMarkGroup } from "@/pages/path-mark-config/hooks/usePathMarks";
import type { PendingSyncButtonRef } from "@/pages/path-mark-config/components/PendingSyncButton";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";
import type { ChildPathInfo } from "./components/DeleteMarksConfirmationModal";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  AiOutlineControl,
  AiOutlineDown,
  AiOutlineFolder,
  AiOutlineReload,
  AiOutlineRight,
  AiOutlineSearch,
  AiOutlineWarning,
} from "react-icons/ai";

import { isCatalogDescendant } from "./catalog";
import CatalogPathActions from "./components/CatalogPathActions";
import DeleteMarksConfirmationModal from "./components/DeleteMarksConfirmationModal";
import PathConfigModal from "./components/PathConfigModal";
import RemotePathInspector, { markReferenceName } from "./components/RemotePathInspector";
import { useMarkCatalog } from "./useMarkCatalog";
import { useRemoteDeviceMarks } from "./useRemoteDeviceMarks";

import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { FileExplorer } from "@/components/FileExplorer";
import "@/components/FileExplorer/LibraryExplorer.scss";
import { HelpCenterButton } from "@/components/HelpCenter";
import { Spinner, toast } from "@/components/bakaui";
import { Button, Chip, Input, PageHeader, Switch } from "@/components/bakaui-next";
import DeviceDot from "@/features/management/DeviceDot";
import { sourceKey } from "@/features/management/api";
import { useManagementSources } from "@/features/management/useManagementSources";
import PathCheckWarnings from "@/pages/path-mark-config/components/PathCheckWarnings";
import PathMarkSettingsButton from "@/pages/path-mark-config/components/PathMarkSettingsButton";
import PendingSyncButton from "@/pages/path-mark-config/components/PendingSyncButton";
import { usePathMarkExplorer } from "@/pages/path-mark-config/hooks/usePathMarkExplorer";
import usePathMarks from "@/pages/path-mark-config/hooks/usePathMarks";
import { quickImportPath } from "@/pages/path-mark-config/quickImport/routes";
import { markPathKey } from "@/pages/path-mark-config/utils/markPathKey";
import BApi from "@/sdk/BApi";
import { IwFsType, PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";

const LOCAL_SCOPE = "local";

const markTypeLabels: Record<number, string> = {
  [PathMarkType.Resource]: "common.label.resource",
  [PathMarkType.Property]: "common.label.property",
  [PathMarkType.MediaLibrary]: "common.label.mediaLibrary",
};

const markChipTones: Record<number, "success" | "accent" | "violet" | "neutral"> = {
  [PathMarkType.Resource]: "success",
  [PathMarkType.Property]: "accent",
  [PathMarkType.MediaLibrary]: "violet",
};

const syncStatusKeys: Record<number, string> = {
  [PathMarkSyncStatus.Pending]: "pending",
  [PathMarkSyncStatus.Syncing]: "syncing",
  [PathMarkSyncStatus.Synced]: "synced",
  [PathMarkSyncStatus.Failed]: "failed",
  [PathMarkSyncStatus.PendingDelete]: "pendingDelete",
};

function groupRemoteMarks(marks: readonly PathMark[]): PathMarkGroup[] {
  const index = new Map<string, PathMarkGroup>();

  for (const mark of marks) {
    const key = markPathKey(mark.path);
    let group = index.get(key);

    if (!group) {
      group = { path: mark.path, marks: [] };
      index.set(key, group);
    }
    group.marks.push(mark);
  }
  for (const group of index.values()) {
    group.marks.sort((a, b) => a.priority - b.priority || a.id - b.id);
  }

  return [...index.values()].sort((a, b) =>
    a.path.localeCompare(b.path, undefined, { numeric: true }),
  );
}

function blockFileAction(event: SyntheticEvent) {
  event.preventDefault();
  event.stopPropagation();
}

type InlinePathSelection =
  | { kind: "local"; key: string; group: PathMarkGroup }
  | { kind: "remote"; key: string; owner: ManagementSource; group: PathMarkGroup };

const PathMarksPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createPortal } = useBakabaseContext();
  const { sources, error: sourcesError, refresh: refreshSources } = useManagementSources();

  const [deviceFilter, setDeviceFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showOnlyInvalid, setShowOnlyInvalid] = useState(false);
  const [collapsedDevices, setCollapsedDevices] = useState<Record<string, boolean>>({});
  const [selectedRowKey, setSelectedRowKey] = useState<string>();
  const [revision, setRevision] = useState(0);

  const localSource = useMemo(() => sources.find((source) => source.isLocal), [sources]);
  const remoteSources = useMemo(() => sources.filter((source) => !source.isLocal), [sources]);
  const hasPeers = remoteSources.length > 0;

  // Keep local store & filesystem checks completely independent of remote devices.
  const {
    allMarks,
    loading: localLoading,
    checkingPaths,
    loadAllMarks,
    getGroupedMarks,
    pathErrorsMap,
    retryPathChecks,
  } = usePathMarks();
  const pendingSyncButtonRef = useRef<PendingSyncButtonRef>(null);

  const remoteStates = useRemoteDeviceMarks(remoteSources, revision);

  // If the filtered remote device disappears or its epoch changes, clear the stale selection.
  useEffect(() => {
    if (
      deviceFilter !== "all" &&
      deviceFilter !== LOCAL_SCOPE &&
      !remoteSources.some((source) => sourceKey(source) === deviceFilter)
    ) {
      setDeviceFilter("all");
    }
  }, [deviceFilter, remoteSources]);

  const allLocalGroups = useMemo(() => getGroupedMarks(), [getGroupedMarks]);
  const invalidLocalGroups = useMemo(
    () => allLocalGroups.filter((group) => group.exists === false),
    [allLocalGroups],
  );
  const invalidPathsCount = invalidLocalGroups.length;
  const localGroups = showOnlyInvalid && invalidPathsCount > 0 ? invalidLocalGroups : allLocalGroups;

  const localGroupsByPath = useMemo(
    () => new Map(allLocalGroups.map((group) => [group.path, group])),
    [allLocalGroups],
  );
  const catalog = useMarkCatalog(localGroups);

  const onChanged = useCallback(() => {
    pendingSyncButtonRef.current?.refresh();

    return loadAllMarks();
  }, [loadAllMarks]);

  const handleConfigureSubPathMarks = useCallback(
    (path: string) => createPortal(PathConfigModal, { path, onMarksChanged: onChanged }),
    [createPortal, onChanged],
  );

  const handleDeletePathMarks = useCallback(
    (path: string) => {
      const group = localGroupsByPath.get(path);
      const marks = group?.marks || [];

      if (marks.length === 0) {
        toast.warning(t("pathMarks.warning.noMarksToDelete"));

        return;
      }

      const childPaths: ChildPathInfo[] = allLocalGroups
        .filter((g) => isCatalogDescendant(path, g.path))
        .map((g) => ({
          path: g.path,
          marks: g.marks,
        }));

      createPortal(DeleteMarksConfirmationModal, {
        path,
        marks,
        childPaths,
        onConfirm: async (includeChildPaths: boolean, cleanup: ReadonlySet<PathMarkType>) => {
          try {
            const toRemove = includeChildPaths
              ? [...marks, ...childPaths.flatMap((child) => child.marks)]
              : marks;
            let totalCount = 0;
            let pending = 0;

            for (const mark of toRemove) {
              if (mark.id == null) continue;
              const removeEffects = cleanup.has(mark.type);
              const response = await BApi.pathMark.softDeletePathMark(mark.id, { removeEffects });

              if (response.code) throw new Error(response.message);
              if (removeEffects) pending++;
              totalCount++;
            }

            toast.success(
              t(
                pending ? "pathMarkConfig.confirm.batchPending" : "pathMarks.success.deletedCount",
                {
                  count: totalCount,
                  pending,
                },
              ),
            );
          } catch (error) {
            console.error("Failed to delete marks", error);
            toast.danger(t("pathMarks.error.deleteMarks"));
          } finally {
            void onChanged();
          }
        },
      });
    },
    [createPortal, allLocalGroups, localGroupsByPath, t, onChanged],
  );

  const canConfigurePath = useCallback(
    (path: string) => {
      const group = localGroupsByPath.get(path);

      return group?.exists !== false && (!group || group.marks.some((mark) => !!mark.path));
    },
    [localGroupsByPath],
  );

  const renderPathActions = useCallback(
    (path: string) => (
      <CatalogPathActions
        canConfigure={canConfigurePath(path)}
        group={localGroupsByPath.get(path)}
        path={path}
        onChanged={onChanged}
        onConfigure={handleConfigureSubPathMarks}
        onDelete={handleDeletePathMarks}
      />
    ),
    [
      localGroupsByPath,
      canConfigurePath,
      handleConfigureSubPathMarks,
      handleDeletePathMarks,
      onChanged,
    ],
  );

  const explorer = usePathMarkExplorer({
    librarySetup: true,
    allMarks,
    onChanged,
    canConfigurePath,
    renderPathActions,
    resolvePath: hasPeers ? (entry) => entry.path : catalog.resolvePath,
  });

  const getEntryBadges = (entry: ExplorerEntry) => {
    const badges = explorer.getEntryBadges?.(entry) ?? [];

    if (catalog.index.nodes.get(entry.path)?.group?.exists !== false) return badges;

    return [
      {
        id: "missing-path",
        label: t<string>("pathMarks.label.invalid"),
        tone: "danger" as const,
      },
      ...badges,
    ];
  };

  const refreshAll = () => {
    refreshSources();
    setRevision((n) => n + 1);
    void onChanged();
  };

  const markBadgeLabel = useCallback(
    (mark: PathMark) => {
      const refName = markReferenceName(mark);
      const typeLabel = t(markTypeLabels[mark.type] ?? "pathMarkConfig.status.unknown");

      return refName
        ? t("pathMarkConfig.inspector.badge", { type: typeLabel, name: refName })
        : typeLabel;
    },
    [t],
  );

  const matchesSearch = useCallback(
    (group: PathMarkGroup, deviceName: string, needle: string) => {
      if (!needle) return true;
      if (group.path.toLowerCase().includes(needle)) return true;
      if (deviceName.toLowerCase().includes(needle)) return true;

      return group.marks.some((mark) => {
        const refName = markReferenceName(mark);
        const typeLabel = t(markTypeLabels[mark.type] ?? "");

        return (
          refName?.toLowerCase().includes(needle) || typeLabel.toLowerCase().includes(needle)
        );
      });
    },
    [t],
  );

  // Build inline sections (local + remote devices in filter scope).
  const inlineSections = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    const localName = localSource?.name
      ? `${t<string>("federation.thisDevice")} · ${localSource.name}`
      : t<string>("federation.thisDevice");

    const sections: Array<
      | {
          kind: "local";
          key: string;
          name: string;
          loading: boolean;
          groups: PathMarkGroup[];
          totalMarkCount: number;
        }
      | {
          kind: "remote";
          key: string;
          owner: ManagementSource;
          name: string;
          status: "loading" | "ready" | "error";
          errorKey?: string;
          groups: PathMarkGroup[];
          totalMarkCount: number;
        }
    > = [];

    if (deviceFilter === "all" || deviceFilter === LOCAL_SCOPE) {
      const filteredLocal = localGroups.filter((group) => matchesSearch(group, localName, needle));

      sections.push({
        kind: "local",
        key: LOCAL_SCOPE,
        name: localName,
        loading: localLoading,
        groups: filteredLocal,
        totalMarkCount: filteredLocal.reduce((sum, g) => sum + g.marks.length, 0),
      });
    }

    for (const remote of remoteStates) {
      if (deviceFilter !== "all" && deviceFilter !== remote.key) continue;
      if (showOnlyInvalid && invalidPathsCount > 0) continue;

      const remoteName = remote.owner.name || remote.owner.serverId.slice(0, 8);
      const grouped = remote.status === "ready" ? groupRemoteMarks(remote.marks) : [];
      const filteredRemote = grouped.filter((group) => matchesSearch(group, remoteName, needle));

      sections.push({
        kind: "remote",
        key: remote.key,
        owner: remote.owner,
        name: remoteName,
        status: remote.status,
        errorKey: remote.errorKey,
        groups: filteredRemote,
        totalMarkCount: filteredRemote.reduce((sum, g) => sum + g.marks.length, 0),
      });
    }

    return sections;
  }, [
    searchQuery,
    localSource,
    deviceFilter,
    localGroups,
    localLoading,
    remoteStates,
    showOnlyInvalid,
    invalidPathsCount,
    matchesSearch,
    t,
  ]);

  const remoteErrorsInScope = useMemo(
    () =>
      remoteStates.filter(
        (remote) =>
          remote.status === "error" && (deviceFilter === "all" || deviceFilter === remote.key),
      ),
    [remoteStates, deviceFilter],
  );

  // Resolve active inline selection (falling back to the first visible path).
  const activeSelection = useMemo<InlinePathSelection | undefined>(() => {
    const allItems: InlinePathSelection[] = [];

    for (const section of inlineSections) {
      if (section.kind === "local") {
        for (const group of section.groups) {
          allItems.push({
            kind: "local",
            key: `local::${group.path}`,
            group,
          });
        }
      } else if (section.status === "ready") {
        for (const group of section.groups) {
          allItems.push({
            kind: "remote",
            key: `${section.key}::${group.path}`,
            owner: section.owner,
            group,
          });
        }
      }
    }

    if (selectedRowKey) {
      const matched = allItems.find((item) => item.key === selectedRowKey);

      if (matched) return matched;
    }

    return allItems[0];
  }, [inlineSections, selectedRowKey]);

  const totalVisiblePaths = inlineSections.reduce((sum, s) => sum + s.groups.length, 0);
  const totalVisibleMarks = inlineSections.reduce((sum, s) => sum + s.totalMarkCount, 0);

  const toggleCollapse = (key: string) => {
    setCollapsedDevices((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="path-marks-page bk-library-setup flex h-full min-h-[460px] flex-col">
      <div className="bk-page flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        <PageHeader
          actions={
            <>
              <Button
                intent="primary"
                size="sm"
                startContent={<AiOutlineControl />}
                onPress={() => navigate(quickImportPath())}
              >
                {t("pathMarks.action.configureMarks")}
              </Button>
              <PendingSyncButton
                ref={pendingSyncButtonRef}
                librarySetup
                onSyncComplete={loadAllMarks}
              />
              {hasPeers && (
                <Button size="sm" startContent={<AiOutlineReload />} onPress={refreshAll}>
                  {t("common.action.refresh")}
                </Button>
              )}
              <PathMarkSettingsButton librarySetup />
            </>
          }
          icon="media"
          title={t("pathMarks.title")}
          titleEnd={<HelpCenterButton topic="pathMark" />}
        />

        {sourcesError && (
          <div className="bk-page-toolbar text-sm text-danger" role="alert">
            {t("pathMarks.remote.deviceError")}
            <Button size="sm" onPress={refreshAll}>
              {t("common.action.retry")}
            </Button>
          </div>
        )}

        {/* Description + summary */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-default-600">
          <span>{t("pathMarks.tip.description")}</span>
          {!localLoading && totalVisiblePaths > 0 && (
            <span className="text-xs tabular-nums text-default-500">
              {t("pathMarks.label.summary", {
                paths: totalVisiblePaths,
                marks: totalVisibleMarks,
              })}
            </span>
          )}
        </div>

        {/* Inline multi-device filter pills & unified cross-device search */}
        {hasPeers && (
          <div className="flex flex-wrap items-center gap-2">
            <div
              aria-label={t<string>("management.deviceFilter")}
              className="flex flex-wrap items-center gap-1.5"
              role="group"
            >
              <Button
                aria-pressed={deviceFilter === "all"}
                intent={deviceFilter === "all" ? "primary" : "secondary"}
                size="sm"
                onPress={() => setDeviceFilter("all")}
              >
                {t("pathMarks.inline.allDevices")}
              </Button>
              <Button
                aria-pressed={deviceFilter === LOCAL_SCOPE}
                intent={deviceFilter === LOCAL_SCOPE ? "primary" : "secondary"}
                size="sm"
                onPress={() => setDeviceFilter(LOCAL_SCOPE)}
              >
                <span>{t("federation.thisDevice")}</span>
                <span className="opacity-70 tabular-nums">({allLocalGroups.length})</span>
              </Button>
              {remoteStates.map((remote) => {
                const name = remote.owner.name || remote.owner.serverId.slice(0, 8);
                const remotePathCount =
                  remote.status === "ready" ? groupRemoteMarks(remote.marks).length : undefined;

                return (
                  <Button
                    key={remote.key}
                    aria-pressed={deviceFilter === remote.key}
                    intent={deviceFilter === remote.key ? "primary" : "secondary"}
                    size="sm"
                    onPress={() => setDeviceFilter(remote.key)}
                  >
                    <DeviceDot
                      isSource
                      name={remote.owner.name}
                      serverId={remote.owner.serverId}
                    />
                    <span className="max-w-44 truncate" title={name}>
                      {name}
                    </span>
                    {remote.status === "error" ? (
                      <Chip tone="warning">{t("management.offline")}</Chip>
                    ) : remotePathCount !== undefined ? (
                      <span className="opacity-70 tabular-nums">({remotePathCount})</span>
                    ) : null}
                  </Button>
                );
              })}
            </div>

            <Input
              isClearable
              aria-label={t<string>("pathMarks.remote.search")}
              className="ml-auto min-w-[220px] max-w-xs flex-1"
              placeholder={t<string>("pathMarks.inline.searchPlaceholder")}
              startContent={<AiOutlineSearch className="text-default-400" />}
              value={searchQuery}
              onClear={() => setSearchQuery("")}
              onValueChange={setSearchQuery}
            />
          </div>
        )}

        {/* Local path check warnings */}
        {(deviceFilter === "all" || deviceFilter === LOCAL_SCOPE) && (
          <PathCheckWarnings
            checking={checkingPaths}
            errors={pathErrorsMap}
            onRetry={retryPathChecks}
          />
        )}

        {/* Local invalid paths warning */}
        {(deviceFilter === "all" || deviceFilter === LOCAL_SCOPE) &&
          !checkingPaths &&
          invalidPathsCount > 0 && (
            <div className="bk-page-toolbar rounded-[var(--bk-radius)] border border-warning-200 bg-warning-50 p-3">
              <AiOutlineWarning className="flex-shrink-0 text-xl text-warning" />
              <div className="min-w-0 flex-1 basis-52">
                <span className="text-warning-700">
                  {t("pathMarks.warning.invalidPaths", { count: invalidPathsCount })}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-default-600">
                  {t("pathMarks.label.showOnlyInvalid")}
                </span>
                <Switch
                  aria-label={t("pathMarks.label.showOnlyInvalid")}
                  isSelected={showOnlyInvalid}
                  onValueChange={setShowOnlyInvalid}
                />
              </div>
            </div>
          )}

        {/* Non-blocking inline warning banners for offline / denied / incompatible remote devices */}
        {hasPeers && remoteErrorsInScope.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {remoteErrorsInScope.map((remote) => {
              const name = remote.owner.name || remote.owner.serverId.slice(0, 8);

              return (
                <div
                  key={remote.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--bk-radius)] border border-warning/30 bg-warning/10 px-3.5 py-2 text-xs text-warning-700"
                  role="alert"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <DeviceDot
                      isSource
                      name={remote.owner.name}
                      serverId={remote.owner.serverId}
                    />
                    <strong>{name}</strong>
                    <span>{t(remote.errorKey ?? "pathMarks.remote.loadError")}</span>
                  </span>
                  <Button size="sm" onPress={refreshAll}>
                    {t("common.action.retry")}
                  </Button>
                </div>
              );
            })}
          </div>
        )}

        {/* Single-device mode: preserve full native FileExplorer */}
        {!hasPeers ? (
          <div className="min-h-60 min-w-0 flex-1 overflow-hidden">
            {localLoading ? (
              <div className="flex h-full items-center justify-center">
                <Spinner size="lg" />
              </div>
            ) : !localGroups.length ? (
              <div className="bk-page-surface flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
                <AiOutlineFolder className="mb-2 text-4xl" />
                <p>{t("pathMarks.empty.noPathMarks")}</p>
                <p className="mt-1 text-sm text-default-500">
                  {t("pathMarks.empty.goToConfigPage")}
                </p>
                <Button
                  className="mt-3"
                  intent="primary"
                  size="sm"
                  onPress={() => navigate(quickImportPath())}
                >
                  {t("pathMarks.action.configureMarks")}
                </Button>
              </div>
            ) : (
              <FileExplorer
                {...explorer}
                folderThumbnails
                appearance="compact"
                getEntryBadges={getEntryBadges}
                getThumbnailUrl={catalog.getThumbnailUrl}
                inspectorModalProps={{
                  className: "bk-root bk-library-setup bk-explorer-inspector",
                  "data-bk-theme": "app",
                  "data-bk-density": "compact",
                }}
                selectable="multiple"
                virtualDirectory={catalog.source}
              />
            )}
          </div>
        ) : (
          /* Multi-device inline two-column workspace (no forced tabs, no nested scrollbars) */
          <div className="grid min-h-[360px] flex-1 grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.95fr)]">
            {/* Left panel: inline device groups */}
            <div className="bk-page-surface overflow-hidden rounded-[var(--bk-radius)]">
              {totalVisiblePaths === 0 &&
              !inlineSections.some((s) => (s.kind === "local" ? s.loading : s.status === "loading")) ? (
                <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center text-sm text-default-500">
                  <AiOutlineFolder className="text-3xl text-default-400" />
                  <p role="status">
                    {searchQuery.trim()
                      ? t("pathMarks.inline.noMatchesAll")
                      : t("pathMarks.empty.noPathMarks")}
                  </p>
                  {!searchQuery.trim() && deviceFilter !== "all" && deviceFilter !== LOCAL_SCOPE ? null : (
                    !searchQuery.trim() && (
                      <Button
                        className="mt-2"
                        intent="primary"
                        size="sm"
                        onPress={() => navigate(quickImportPath())}
                      >
                        {t("pathMarks.action.configureMarks")}
                      </Button>
                    )
                  )}
                </div>
              ) : (
                inlineSections.map((section) => {
                  if (section.kind === "remote" && section.status === "error") return null;
                  if (searchQuery.trim() && section.groups.length === 0) return null;

                  const collapsed = !!collapsedDevices[section.key];
                  const isLoadingSection =
                    section.kind === "local" ? section.loading : section.status === "loading";

                  return (
                    <section
                      key={section.key}
                      className="border-b border-[var(--bk-line)] last:border-b-0"
                    >
                      <button
                        aria-expanded={!collapsed}
                        className="flex w-full items-center justify-between gap-2 bg-[var(--bk-raised)] px-3 py-2.5 text-left transition-colors hover:bg-[var(--bk-tint)]/50"
                        type="button"
                        onClick={() => toggleCollapse(section.key)}
                      >
                        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[var(--bk-ink)]">
                          {collapsed ? (
                            <AiOutlineRight aria-hidden className="shrink-0 text-xs text-default-400" />
                          ) : (
                            <AiOutlineDown aria-hidden className="shrink-0 text-xs text-default-400" />
                          )}
                          {section.kind === "remote" && (
                            <DeviceDot
                              isSource
                              name={section.owner.name}
                              serverId={section.owner.serverId}
                            />
                          )}
                          <span className="truncate">{section.name}</span>
                          {section.kind === "local" ? (
                            <Chip tone="success">{t("pathMarks.inline.editable")}</Chip>
                          ) : (
                            <Chip tone="violet">{t("pathMarks.remote.readOnly")}</Chip>
                          )}
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-default-500">
                          {t("pathMarks.label.summary", {
                            paths: section.groups.length,
                            marks: section.totalMarkCount,
                          })}
                        </span>
                      </button>

                      {!collapsed && (
                        <div>
                          {isLoadingSection ? (
                            <div className="flex items-center gap-2 px-4 py-4 text-xs text-default-500">
                              <Spinner size="sm" />
                              <span>
                                {t("pathMarks.inline.loadingDevice", { name: section.name })}
                              </span>
                            </div>
                          ) : section.groups.length === 0 ? (
                            <div className="px-4 py-4 text-xs text-default-500">
                              {t("pathMarks.inline.noPathsOnDevice")}
                            </div>
                          ) : (
                            section.groups.map((group) => {
                              const rowKey =
                                section.kind === "local"
                                  ? `local::${group.path}`
                                  : `${section.key}::${group.path}`;
                              const selected = activeSelection?.key === rowKey;
                              const isRemote = section.kind === "remote";

                              return (
                                <div
                                  key={rowKey}
                                  className={`cursor-pointer border-t border-dashed border-[var(--bk-line)] px-4 py-2.5 transition-colors ${
                                    selected
                                      ? "bg-[var(--bk-selected)] shadow-[inset_3px_0_0_var(--bk-violet)]"
                                      : "hover:bg-[var(--bk-raised)]/60"
                                  }`}
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => setSelectedRowKey(rowKey)}
                                  onContextMenuCapture={isRemote ? blockFileAction : undefined}
                                  onDoubleClickCapture={isRemote ? blockFileAction : undefined}
                                  onDragOverCapture={isRemote ? blockFileAction : undefined}
                                  onDragStartCapture={isRemote ? blockFileAction : undefined}
                                  onDropCapture={isRemote ? blockFileAction : undefined}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                      e.preventDefault();
                                      setSelectedRowKey(rowKey);
                                    } else if (isRemote && (e.key === "Delete" || e.key === "Backspace")) {
                                      blockFileAction(e);
                                    }
                                  }}
                                >
                                  <div className="flex items-center gap-2">
                                    <AiOutlineFolder
                                      aria-hidden
                                      className="shrink-0 text-default-400"
                                    />
                                    <span
                                      className="break-all font-mono text-xs font-medium text-[var(--bk-ink)]"
                                      dir="ltr"
                                    >
                                      {group.path}
                                    </span>
                                  </div>
                                  <div className="mt-1.5 flex flex-wrap gap-1.5 pl-6">
                                    {!isRemote && group.exists === false && (
                                      <Chip tone="danger">{t("pathMarks.label.invalid")}</Chip>
                                    )}
                                    {group.marks.map((mark) => {
                                      const statusKey = syncStatusKeys[mark.syncStatus];
                                      const showStatus =
                                        statusKey === "pending" ||
                                        statusKey === "syncing" ||
                                        statusKey === "failed";

                                      return (
                                        <Chip
                                          key={mark.id}
                                          tone={markChipTones[mark.type] ?? "neutral"}
                                        >
                                          {markBadgeLabel(mark)}
                                          {showStatus &&
                                            ` · ${t(`pathMarkConfig.status.${statusKey}`)}`}
                                        </Chip>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </section>
                  );
                })
              )}
            </div>

            {/* Right panel: context-sensitive inspector (full local editor OR remote read-only inspector) */}
            <aside
              aria-label={t("pathMarkConfig.inspector.title")}
              className="bk-page-surface bk-explorer-inspector rounded-[var(--bk-radius)] p-4"
            >
              {!activeSelection ? (
                <p className="py-8 text-center text-sm text-default-500">
                  {t("pathMarks.inline.selectPrompt")}
                </p>
              ) : activeSelection.kind === "remote" ? (
                <RemotePathInspector
                  key={activeSelection.key}
                  group={activeSelection.group}
                  owner={activeSelection.owner}
                />
              ) : explorer.renderInspector ? (
                explorer.renderInspector({
                  selectedEntries: [
                    {
                      path: activeSelection.group.path,
                      name: activeSelection.group.path.split(/[\\/]/).filter(Boolean).pop() || activeSelection.group.path,
                      isDirectory:
                        activeSelection.group.fsType == null ||
                        activeSelection.group.fsType === IwFsType.Directory ||
                        activeSelection.group.fsType === IwFsType.Drive ||
                        activeSelection.group.fsType === IwFsType.Invalid,
                    } as ExplorerEntry,
                  ],
                  directory: undefined,
                })
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <Chip tone="success">{t("pathMarks.inline.editable")}</Chip>
                  </div>
                  <h3 className="break-all text-sm font-semibold text-[var(--bk-ink)]" dir="ltr">
                    {activeSelection.group.path}
                  </h3>
                  {renderPathActions(activeSelection.group.path)}
                </div>
              )}
            </aside>
          </div>
        )}
      </div>
    </div>
  );
};

PathMarksPage.displayName = "PathMarksPage";

export default PathMarksPage;
