import type { SyntheticEvent } from "react";
import type { ExplorerBadge, ExplorerEntry } from "@/components/FileExplorer";
import type { ManagementSource } from "@/features/management/api";
import type { PathMarkGroup } from "@/pages/path-mark-config/hooks/usePathMarks";
import type {
  BakabaseAbstractionsModelsDomainPathMark as PathMark,
  BakabaseAbstractionsModelsDomainExtensionGroup as ExtensionGroup,
} from "@/sdk/Api";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { checkRemotePath, readRemoteMarks, remoteErrorKey } from "../remote";
import { useMarkCatalog } from "../useMarkCatalog";

import { Button, Chip } from "@/components/bakaui-next";
import { FileExplorer } from "@/components/FileExplorer";
import PageLoading from "@/components/PageLoading";
import { sourceKey } from "@/features/management/api";
import { createResourceApi } from "@/features/management/resourceApi";
import { parseMarkConfig } from "@/pages/path-mark-config/components/MarkConfigModal/utils";
import RuleSummary from "@/pages/path-mark-config/components/CopyMarks/RuleSummary";
import { markPathKey } from "@/pages/path-mark-config/utils/markPathKey";
import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";

const labels = {
  [PathMarkType.Resource]: "common.label.resource",
  [PathMarkType.Property]: "common.label.property",
  [PathMarkType.MediaLibrary]: "common.label.mediaLibrary",
};
const tones = {
  [PathMarkType.Resource]: "success",
  [PathMarkType.Property]: "primary",
  [PathMarkType.MediaLibrary]: "secondary",
} as const;
const states = {
  [PathMarkSyncStatus.Pending]: "pending",
  [PathMarkSyncStatus.Syncing]: "syncing",
  [PathMarkSyncStatus.Synced]: "synced",
  [PathMarkSyncStatus.Failed]: "failed",
  [PathMarkSyncStatus.PendingDelete]: "pendingDelete",
} as const;

function reference(mark: PathMark) {
  if (mark.type === PathMarkType.Property) return mark.property?.name;
  if (mark.type === PathMarkType.MediaLibrary)
    return (
      mark.mediaLibraries?.map((library) => library.name).join(", ") || mark.mediaLibrary?.name
    );
}

function PathCheck({ owner, mark }: { owner: ManagementSource; mark: PathMark }) {
  const { t } = useTranslation();
  const active = useRef<AbortController>();
  const [result, setResult] = useState<string>();
  const [checking, setChecking] = useState(false);

  useEffect(() => () => active.current?.abort(), []);
  const check = async () => {
    active.current?.abort();
    const controller = new AbortController();

    active.current = controller;
    setChecking(true);
    setResult(undefined);
    try {
      const key = await checkRemotePath(owner, mark, controller.signal);

      if (!controller.signal.aborted) setResult(key);
    } catch (error) {
      if (!controller.signal.aborted)
        setResult(remoteErrorKey(error, "pathMarks.remote.unchecked"));
    } finally {
      if (!controller.signal.aborted) setChecking(false);
    }
  };

  return (
    <div className="bk-page-toolbar text-xs">
      <Button isLoading={checking} size="sm" onPress={check}>
        {t("pathMarks.remote.check")}
      </Button>
      {result && <span role="status">{t(result)}</span>}
    </div>
  );
}

function blockFileAction(event: SyntheticEvent) {
  event.preventDefault();
  event.stopPropagation();
}

function RemoteCatalog({ owner, marks }: { owner: ManagementSource; marks: PathMark[] }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [extensions, setExtensions] = useState<ExtensionGroup[]>([]);

  useEffect(() => {
    if (
      !marks.some(
        (mark) =>
          mark.type === PathMarkType.Resource &&
          parseMarkConfig(mark.configJson, mark.type).extensionGroupIds?.length,
      )
    )
      return;
    const controller = new AbortController();
    const { signal } = controller;

    // The summary already renders #id if this owner's extension catalog isn't ready.
    void createResourceApi(owner)
      .extensionGroup.getAllExtensionGroups({ signal, showErrorToast: false })
      .then(({ code, data }) => {
        if (!signal.aborted && !code && Array.isArray(data)) setExtensions(data);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [marks]);
  const groups = useMemo(() => {
    const index = new Map<string, PathMarkGroup>();
    const needle = query.trim().toLowerCase();

    for (const mark of marks) {
      if (
        needle &&
        ![mark.path, reference(mark), t(labels[mark.type])].some((value) =>
          value?.toLowerCase().includes(needle),
        )
      )
        continue;
      const key = markPathKey(mark.path);
      let group = index.get(key);

      if (!group) {
        group = { path: mark.path, marks: [] };
        index.set(key, group);
      }
      group.marks.push(mark);
    }
    for (const group of index.values()) group.marks.sort((a, b) => a.priority - b.priority);

    return [...index.values()];
  }, [marks, query, t]);
  const { source, index } = useMarkCatalog(groups);
  const directory = useMemo(
    () => ({
      ...source,
      search: { label: t<string>("pathMarks.remote.search"), onChange: setQuery },
    }),
    [source, t],
  );

  function describe(mark: PathMark): ExplorerBadge {
    const name = reference(mark);
    const type = t(labels[mark.type] ?? "pathMarkConfig.status.unknown");
    const label = name ? t("pathMarkConfig.inspector.badge", { type, name }) : type;
    const state = states[mark.syncStatus];
    const status = t(`pathMarkConfig.status.${state ?? "unknown"}`);

    return {
      id: mark.id,
      label,
      tone: tones[mark.type],
      title: `${label} · ${status}`,
      syncStatus:
        state === "pending" || state === "syncing" || state === "failed"
          ? { state, label: status }
          : undefined,
    };
  }
  const groupOf = (entry?: ExplorerEntry) => entry && index.nodes.get(entry.path)?.group;

  return (
    <>
      <div className="bk-page-toolbar text-sm">
        <Chip tone="violet">{t("pathMarks.remote.readOnly")}</Chip>
        <span className="min-w-0 break-words text-default-600">
          {t("pathMarks.remote.hint", { name: owner.name || owner.serverId.slice(0, 8) })}
        </span>
        <span className="text-xs text-default-500 tabular-nums" role="status">
          {groups.length
            ? t("pathMarks.label.summary", {
                paths: groups.length,
                marks: groups.reduce((count, group) => count + group.marks.length, 0),
              })
            : t("pathMarks.remote.noMatches")}
        </span>
      </div>
      <div
        className="min-h-60 min-w-0 flex-1 overflow-hidden"
        onDoubleClickCapture={blockFileAction}
        onDragOverCapture={blockFileAction}
        onDragStartCapture={blockFileAction}
        onDropCapture={blockFileAction}
      >
        <FileExplorer
          fitExpandedFolders
          appearance="compact"
          getEntryBadges={(entry) => groupOf(entry)?.marks.map(describe) ?? []}
          inspectorLabel={t("pathMarkConfig.inspector.title")}
          inspectorModalProps={{
            className: "bk-root bk-library-setup bk-explorer-inspector",
            "data-bk-theme": "app",
            "data-bk-density": "compact",
          }}
          rememberView={false}
          renderInspector={({ selectedEntries, directory }) => {
            const group = groupOf(selectedEntries[0] ?? directory);

            if (!group)
              return <p className="text-sm text-default-500">{t("pathMarks.remote.select")}</p>;

            return (
              <div className="bk-mark-inspector flex min-w-0 flex-col">
                <h3 className="break-all text-sm" dir="ltr">
                  {group.path}
                </h3>
                <PathCheck key={group.marks[0].id} mark={group.marks[0]} owner={owner} />
                {group.marks.map((mark) => (
                  <section key={mark.id} className="bk-mark-rule rounded-lg p-2.5 text-sm">
                    <h4 className="break-all">{describe(mark).label}</h4>
                    <div className="bk-rule-description my-1 text-xs">
                      <RuleSummary
                        groups={extensions}
                        path={mark.path}
                        rule={{ ...mark, relative: "" }}
                      />
                    </div>
                    <div
                      className="text-xs"
                      data-rule-status={states[mark.syncStatus] ?? "unknown"}
                    >
                      {t(`pathMarkConfig.status.${states[mark.syncStatus] ?? "unknown"}`)}
                      {mark.priority > 0 && (
                        <span className="ml-2">
                          {t("common.label.priority")} {mark.priority}
                        </span>
                      )}
                      {mark.syncError && <p>{mark.syncError}</p>}
                    </div>
                  </section>
                ))}
              </div>
            );
          }}
          selectable="single"
          virtualDirectory={directory}
        />
      </div>
    </>
  );
}

export default function RemotePathMarks({
  owner,
  onRetry,
}: {
  owner?: ManagementSource;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const [marks, setMarks] = useState<PathMark[]>();
  const [error, setError] = useState<string>();
  const unavailable =
    !owner || owner.isLocal
      ? "management.error.sourceRemoved"
      : owner.metadata?.denied
        ? "federation.error.ManagedSourceDenied"
        : !owner.available || !owner.libraryEpoch
          ? remoteErrorKey({ code: owner.errorCode }, "federation.error.ManagedSourceUnavailable")
          : undefined;
  const identity = owner && sourceKey(owner);

  useEffect(() => {
    setMarks(undefined);
    setError(undefined);
    if (!owner || unavailable) return;
    const controller = new AbortController();

    void readRemoteMarks(owner, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setMarks(result);
      },
      (cause) => {
        if (!controller.signal.aborted) setError(remoteErrorKey(cause));
      },
    );

    return () => controller.abort();
    // Metadata progress ticks do not invalidate a live read of the selected owner's rules.
  }, [identity, unavailable]);

  const failure = unavailable ?? error;

  if (failure || marks?.length === 0)
    return (
      <div className="bk-page-surface flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
        <p role={failure ? "alert" : "status"}>{t(failure ?? "pathMarks.empty.noPathMarks")}</p>
        {failure && (
          <Button size="sm" onPress={onRetry}>
            {t("common.action.retry")}
          </Button>
        )}
      </div>
    );
  if (!marks || !owner) return <PageLoading />;

  return <RemoteCatalog marks={marks} owner={owner} />;
}
