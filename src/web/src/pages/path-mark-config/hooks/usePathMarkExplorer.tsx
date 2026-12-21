import type { ReactNode } from "react";
import type {
  ExplorerBadge,
  ExplorerEntry,
  ExplorerInspectorContext,
} from "@/components/FileExplorer";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { MenuItem } from "@szhsin/react-menu";

import CopyMarksModal from "../components/CopyMarks";
import MarkConfigModal from "../components/MarkConfigModal";
import DeletePathMarkModal from "../components/DeletePathMarkModal";
import MarkTransferDestination from "../components/MarkTransferDestination";
import PathMarkInspector from "../components/PathMarkInspector";
import ExampleInspector from "../components/ExampleInspector";
import { markPathKey } from "../utils/markPathKey";
import { useMarkTransfer, type MarkTransferMode, copyModifierLabel } from "./useMarkTransfer";
import { usePathMarkExample } from "./usePathMarkExample";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { toast } from "@/components/bakaui";
import BApi from "@/sdk/BApi";
import { PathMarkType, PathMarkSyncStatus } from "@/sdk/constants";
import { usePathMarksStore } from "@/stores/pathMarks";

type Options = {
  librarySetup?: boolean;
  allMarks: PathMark[];
  onChanged: () => void;
  resolvePath?: (entry: ExplorerEntry) => string | undefined;
  canConfigurePath?: (path: string) => boolean;
  renderPathActions?: (path: string) => ReactNode;
};

const typeInfo = {
  [PathMarkType.Resource]: {
    key: "common.label.resource",
    tone: "success",
    add: "pathMarkConfig.action.addResourceMark",
  },
  [PathMarkType.Property]: {
    key: "common.label.property",
    tone: "primary",
    add: "pathMarkConfig.action.addPropertyMark",
  },
  [PathMarkType.MediaLibrary]: {
    key: "common.label.mediaLibrary",
    tone: "secondary",
    add: "pathMarkConfig.action.addMediaLibraryMark",
  },
} as const;

// Only the status of this mark (including its live updates) identifies which rules
// are running. A background sync task can cover other marks in the same directory.
function syncCorner(status: PathMarkSyncStatus) {
  switch (status) {
    case PathMarkSyncStatus.Pending:
      return "pending";
    case PathMarkSyncStatus.Syncing:
      return "syncing";
    case PathMarkSyncStatus.Failed:
      return "failed";
  }
}

const markTypes = [PathMarkType.Resource, PathMarkType.Property, PathMarkType.MediaLibrary];
const empty: readonly PathMark[] = [];
const entryPath = (entry: ExplorerEntry) => entry.path;
const configurable = () => true;

export function usePathMarkExplorer({
  librarySetup,
  allMarks,
  onChanged,
  resolvePath = entryPath,
  canConfigurePath = configurable,
  renderPathActions,
}: Options) {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const example = usePathMarkExample(onChanged);

  const live = usePathMarksStore((state) => state.marks);
  const deleted = usePathMarksStore((state) => state.deletedMarkIds);
  const activeMarks = useMemo(() => {
    const marks = new Map(allMarks.map((mark) => [mark.id, mark]));
    for (const [id, latest] of live) {
      const stored = marks.get(id);
      marks.set(id, {
        ...stored,
        ...latest,
        property: latest.property ?? stored?.property,
        mediaLibraries: latest.mediaLibraries ?? stored?.mediaLibraries,
        mediaLibrary: latest.mediaLibrary ?? stored?.mediaLibrary,
      });
    }
    return [...marks.values()].filter(
      (mark) =>
        mark.path &&
        !deleted.has(mark.id) &&
        !mark.isDeleted &&
        mark.syncStatus !== PathMarkSyncStatus.PendingDelete,
    );
  }, [allMarks, live, deleted]);
  const transfer = useMarkTransfer({ allMarks: activeMarks, onChanged });
  const marksByPath = useMemo(() => {
    const groups = new Map<string, PathMark[]>();
    for (const mark of activeMarks) {
      const key = markPathKey(mark.path);
      const group = groups.get(key);
      if (group) group.push(mark);
      else groups.set(key, [mark]);
    }
    for (const group of groups.values())
      group.sort((a, b) => a.type - b.type || a.priority - b.priority || a.id - b.id);
    return groups;
  }, [activeMarks]);

  const direct = (path: string) => marksByPath.get(markPathKey(path)) ?? empty;
  const describe = (mark: PathMark) => {
    const info = typeInfo[mark.type] ?? { key: "pathMarkConfig.status.unknown", tone: "default" };
    const type = t(info.key);
    const name =
      mark.type === PathMarkType.Property
        ? mark.property?.name
        : mark.type === PathMarkType.MediaLibrary
          ? (mark.mediaLibraries ?? (mark.mediaLibrary ? [mark.mediaLibrary] : []))
              .map((library) => library.name)
              .filter(Boolean)
              .join(", ")
          : undefined;
    const label = name ? t("pathMarkConfig.inspector.badge", { type, name }) : type;
    const drag = transfer.getMarkDragProps(mark);
    const title = drag.onDragStart
      ? t("pathMarkConfig.inspector.drag", {
          name: label,
          modifier: copyModifierLabel(),
        })
      : label;
    const state = syncCorner(mark.syncStatus);
    if (!state) return { ...drag, label, title, tone: info.tone };

    const status = t<string>(
      state === "pending" ? "pathMarkConfig.action.pendingSync" : `pathMarkConfig.status.${state}`,
    );
    const message = state === "failed" && mark.syncError ? `${status} · ${mark.syncError}` : status;

    return {
      ...drag,
      label,
      title: `${message}\n${title}`,
      tone: info.tone,
      syncStatus: { state, label: status } as const,
    };
  };

  const edit = (mark: PathMark) =>
    createPortal(MarkConfigModal, {
      librarySetup,
      mark,
      markType: mark.type,
      rootPath: mark.path,
      onResourceChangeSaved: onChanged,
      onSave: async (changes) => {
        const response = await BApi.pathMark.updatePathMark(mark.id, {
          ...changes,
          path: mark.path,
        });
        if (response.code) throw new Error(response.message || t("pathMarkConfig.error.saveMark"));
        onChanged();
        toast.success(t("pathMarkConfig.success.markUpdated"));
      },
    });

  const copyFrom = (targetPath: string) => createPortal(CopyMarksModal, {targetPath,onChanged});
  const add = (paths: string[], type: PathMarkType, directory=false) => {
    // A partially successful batch can be retried in the same editor without recreating saved rules.
    const completed = new Set<string>();
    createPortal(MarkConfigModal, {
      librarySetup,
      markType: type,
      rootPath: paths[0],
      rootPaths: paths,
      allowTypeChange: paths.length===1,
      onCopyFrom: directory&&paths.length===1?()=>copyFrom(paths[0]):undefined,
      onSave: async (changes) => {
        try {
          for (const path of paths) {
            if (completed.has(path)) continue;
            const response = await BApi.pathMark.addPathMark({ ...changes, path }, { showErrorToast: false });
            if (response.code === 409) {
              toast.warning(t("pathMarkConfig.error.duplicate"));
              return false;
            }
            if (response.code)
              throw new Error(response.message || t("pathMarkConfig.error.addMarks"));
            completed.add(path);
          }
        } finally {
          if (completed.size) onChanged();
        }
        toast.success(t("pathMarkConfig.success.markAddedToCount", { count: completed.size }));
      },
    });
  };

  const actions = {
    describe,
    edit,
    remove: (mark: PathMark) => createPortal(DeletePathMarkModal, { mark, onChanged }),
    transfer: (mark: PathMark, mode: MarkTransferMode) =>
      createPortal(MarkTransferDestination, { mark, mode, onTransfer: transfer.transferMark }),
    sync: async (mark: PathMark) => {
      try {
        const response = await BApi.pathMark.startPathMarkSync([mark.id]);
        if (response.code) throw new Error(response.message);
        onChanged();
        toast.success(t("pathMarkConfig.success.syncStarted"));
      } catch {
        toast.danger(t("pathMarkConfig.error.syncFailed"));
      }
    },
  };
  const startExample = (path: string) =>
    example.start(path, (target) => direct(target).length > 0, direct(path));
  const targets = (entries: readonly ExplorerEntry[]) =>
    entries.flatMap((entry) => {
      const path = resolvePath(entry);
      return path ? [{ entry, path }] : [];
    });

  function getEntryBadges(entry: ExplorerEntry): readonly ExplorerBadge[] {
    const path = resolvePath(entry);
    if (!path) return [];
    const planned = example.plans.get(markPathKey(path)) ?? [];
    const pending = planned.filter((m) => !m.existing).map(({ source }) => {
      const { label, tone } = source ? describe(source) : { label: t<string>("common.label.resource"), tone: "success" as const };
      return {
        id: `planned-${source?.id ?? "resource"}`,
        label,
        title: t<string>("pathMarkConfig.markByExample.plannedBadge", { name: label }),
        tone,
        pending: true,
      };
    });
    return [...pending, ...direct(path).map((mark) => ({ id: mark.id, ...describe(mark), onPress: () => edit(mark) }))];
  }

  function renderInspector({ selectedEntries, directory }: ExplorerInspectorContext) {
    if (example.sample) return <ExampleInspector example={example} describe={describe} />;
    const items = targets(selectedEntries.length ? selectedEntries : directory ? [directory] : []);
    const path = items[0]?.path;
    return (
      <PathMarkInspector
        key={items.map((item) => item.path).join("\0")}
        items={items}
        marks={items.length === 1 ? direct(path) : empty}
        canConfigure={items.every((item) => canConfigurePath(item.path))}
        add={(type) =>
          add(
            items.map((item) => item.path),
            type, items.length===1&&items[0].entry.isDirectory,
          )
        }
        copyFrom={()=>copyFrom(path)}
        startExample={() => startExample(path)}
        actions={actions}
        pathActions={items.length === 1 && renderPathActions?.(path)}
      />
    );
  }

  return {
    fitExpandedFolders: true,
    getEntryBadges,
    renderInspector,
    inspectorLabel: t("pathMarkConfig.inspector.title"),
    getEntryDropProps: (entry: ExplorerEntry) => {
      const path = resolvePath(entry);
      return path && canConfigurePath(path) ? transfer.getPathDropProps(path) : undefined;
    },
    getEntryHighlight: (entry: ExplorerEntry) => {
      const path = resolvePath(entry);
      return path && example.layerRule && example.preview?.paths.has(markPathKey(path))
        ? t("pathMarkConfig.inspector.match")
        : undefined;
    },
    renderExtraContextMenuItems: (entries: readonly ExplorerEntry[]) => {
      const items = targets(entries);
      if (!items.length || items.some((item) => !canConfigurePath(item.path))) return null;
      const paths = items.map((item) => item.path);
      return (
        <>
          {markTypes.map((type) => (
            <MenuItem key={type} onClick={() => add(paths, type, items.length===1&&items[0].entry.isDirectory)}>
              {t(typeInfo[type].add, { count: paths.length })}
            </MenuItem>
          ))}
          {items.length === 1 && items[0].entry.isDirectory && (
            <MenuItem onClick={()=>copyFrom(paths[0])}>{t("pathMarkGuide.copy")}</MenuItem>
          )}
          {items.length===1&&items[0].entry.isDirectory&&(
            <MenuItem onClick={() => startExample(paths[0])}>
              {t("pathMarkConfig.inspector.byExample")}
            </MenuItem>
          )}
        </>
      );
    },
  };
}

export default usePathMarkExplorer;
