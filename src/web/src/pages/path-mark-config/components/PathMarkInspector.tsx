import type { ReactNode, DragEventHandler } from "react";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";
import type { ExplorerEntry, ExplorerBadge } from "@/components/FileExplorer";
import type { MarkTransferMode } from "../hooks/useMarkTransfer";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuFile,
  LuFolder,
  LuFiles,
  LuPencil,
  LuMoreHorizontal,
  LuLayers,
  LuCopy,
  LuGripVertical,
} from "react-icons/lu";

import { Button, Chip } from "@/components/bakaui";
import PendingBadgeCorner from "@/components/PendingBadgeCorner";
import type { PathMarkType } from "@/sdk/constants";
import { PathMarkSyncStatus } from "@/sdk/constants";
import MarkDescription from "./MarkDescription";
import AddMarkDropdown from "./AddMarkDropdown";
import { folderName } from "../utils/markByExample";

import "./inspectors.scss";

export type MarkBadge = Pick<ExplorerBadge, "label" | "tone" | "title" | "syncStatus"> & {
  onDragStart?: DragEventHandler<HTMLElement>;
  onDragEnd?: DragEventHandler<HTMLElement>;
};

const statusKeys = {
  [PathMarkSyncStatus.Pending]: "pending",
  [PathMarkSyncStatus.Syncing]: "syncing",
  [PathMarkSyncStatus.Synced]: "synced",
  [PathMarkSyncStatus.Failed]: "failed",
  [PathMarkSyncStatus.PendingDelete]: "pendingDelete",
};

type Actions = {
  describe: (mark: PathMark) => MarkBadge;
  edit: (mark: PathMark) => void;
  remove: (mark: PathMark) => void;
  sync: (mark: PathMark) => Promise<void>;
  transfer: (mark: PathMark, mode: MarkTransferMode) => void;
};

function InspectorRule({ mark, actions }: { mark: PathMark; actions: Actions }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const badge = actions.describe(mark);
  const busy = mark.syncStatus === PathMarkSyncStatus.Syncing || syncing;
  const sync = async () => {
    setSyncing(true);
    try {
      await actions.sync(mark);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="bk-mark-rule min-w-0 rounded-lg border border-divider bg-content1 p-2.5">
      <div className="flex items-center justify-between gap-1">
        <span
          className="inline-flex min-w-0 max-w-full items-center gap-1"
          role="presentation"
          data-explorer-badges=""
          draggable={!!badge.onDragStart}
          onPointerDown={event => event.stopPropagation()}
          onMouseDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
          onDoubleClick={event => event.stopPropagation()}
          onDragStart={badge.onDragStart}
          onDragEnd={event => { event.stopPropagation(); badge.onDragEnd?.(event); }}
          title={badge.title}
        >
          {badge.onDragStart && (
            <LuGripVertical aria-hidden className="shrink-0 cursor-grab text-default-400" />
          )}
          <Chip
            className="bk-mark-label"
            classNames={{
              base: badge.syncStatus
                ? "relative mr-[5px] min-w-0 overflow-visible pr-3"
                : undefined,
              content: "flex min-w-0",
            }}
            color={badge.tone}
            data-tone={badge.tone}
            size="sm"
            variant="flat"
          >
            <span className="truncate">{badge.label}</span>
            {badge.syncStatus && <PendingBadgeCorner state={badge.syncStatus.state} />}
          </Chip>
        </span>
        <div className="bk-rule-tools flex shrink-0">
          <Button
            isIconOnly
            size="sm"
            variant="light"
            className="h-7 min-w-7 w-7"
            title={t("common.action.edit")}
            aria-label={t("pathMarkConfig.inspector.editRule", { name: badge.label })}
            onPress={() => actions.edit(mark)}
          >
            <LuPencil aria-hidden />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="light"
            className="h-7 min-w-7 w-7"
            aria-expanded={expanded}
            title={t("common.action.more")}
            aria-label={t("pathMarkConfig.inspector.more", { name: badge.label })}
            onPress={() => setExpanded(!expanded)}
          >
            <LuMoreHorizontal aria-hidden />
          </Button>
        </div>
      </div>
      <MarkDescription
        className="bk-rule-description mt-1 block break-words text-xs text-default-600"
        mark={mark}
        priority={mark.priority}
      />
      <div
        className={
          mark.syncStatus === PathMarkSyncStatus.Failed
            ? "mt-1 text-xs text-danger"
            : "mt-1 text-xs text-default-500"
        }
        data-rule-status={badge.syncStatus?.state ?? "ready"}
      >
        {t(`pathMarkConfig.status.${statusKeys[mark.syncStatus] ?? "unknown"}`)} {mark.syncError}
        {mark.priority > 0 && (
          <span className="ml-2">
            {t("common.label.priority")} {mark.priority}
          </span>
        )}
      </div>
      {expanded && (
        <div className="bk-rule-commands mt-2 flex flex-wrap gap-1 border-t border-divider pt-2">
          <Button
            size="sm"
            variant="flat"
            isDisabled={!badge.onDragStart}
            onPress={() => actions.transfer(mark, "move")}
          >
            {t("pathMarkConfig.inspector.moveTo")}
          </Button>
          <Button
            size="sm"
            variant="flat"
            isDisabled={!badge.onDragStart}
            onPress={() => actions.transfer(mark, "copy")}
          >
            {t("pathMarkConfig.inspector.copyTo")}
          </Button>
          <Button size="sm" variant="light" isDisabled={busy} onPress={() => void sync()}>
            {t("pathMarkConfig.action.syncNow")}
          </Button>
          <Button
            className="bk-rule-delete"
            color="danger"
            size="sm"
            variant="light"
            onPress={() => actions.remove(mark)}
          >
            {t("common.action.delete")}
          </Button>
        </div>
      )}
    </div>
  );
}

export type InspectorPath = { entry: ExplorerEntry; path: string };
export default function PathMarkInspector({
  items,
  marks,
  canConfigure,
  add,
  startExample,
  copyFrom,
  actions,
  pathActions,
}: {
  items: InspectorPath[];
  marks: readonly PathMark[];
  canConfigure: boolean;
  add: (type: PathMarkType) => void;
  startExample: () => void;
  copyFrom?:()=>void;
  actions: Actions;
  pathActions?: ReactNode;
}) {
  const { t } = useTranslation();

  if (!items.length)
    return (
      <p className="bk-mark-hint text-sm text-default-500">
        {t("pathMarkConfig.inspector.select")}
      </p>
    );
  const multiple = items.length > 1;
  const { entry, path } = items[0];
  const Icon = multiple ? LuFiles : entry.isDirectory ? LuFolder : LuFile;

  return (
    <div className="bk-mark-inspector flex min-w-0 flex-col gap-4">
      <div>
        <h3 className="flex min-w-0 items-center gap-2 text-base font-semibold">
          <Icon aria-hidden className="bk-path-icon shrink-0 text-default-500" />
          <span className="truncate" title={multiple ? undefined : path}>
            {multiple
              ? t("pathMarkConfig.inspector.selection", { count: items.length })
              : folderName(entry.name || path)}
          </span>
        </h3>
        <ul className="bk-mark-hint mt-1 max-h-28 overflow-y-auto text-xs text-default-500">
          {items.map((item) => (
            <li className="truncate" key={item.path} title={item.path} dir="ltr">
              {item.path}
            </li>
          ))}
        </ul>
      </div>
      {canConfigure && <AddMarkDropdown onSelect={add} />}
      {!multiple && (
        <section className="bk-inspector-section min-w-0 border-t border-divider pt-3">
          <h4 className="mb-2 text-sm font-medium">
            {t("pathMarkConfig.inspector.direct", { count: marks.length })}
          </h4>
          <div className="space-y-2">
            {marks.map((mark) => (
              <InspectorRule key={mark.id} mark={mark} actions={actions} />
            ))}
          </div>
        </section>
      )}
      {!multiple && canConfigure && entry.isDirectory && (
        <Button
          className="bk-inspector-link"
          color="primary"
          size="sm"
          startContent={<LuLayers aria-hidden />}
          variant="light"
          onPress={startExample}
        >
          {t("pathMarkConfig.inspector.byExample")}
        </Button>
      )}
      {!multiple && canConfigure && entry.isDirectory && copyFrom && (
        <Button
          className="bk-inspector-link"
          color="primary"
          size="sm"
          startContent={<LuCopy aria-hidden />}
          variant="light"
          onPress={copyFrom}
        >
          {t("pathMarkGuide.copy")}
        </Button>
      )}
      {pathActions}
    </div>
  );
}
