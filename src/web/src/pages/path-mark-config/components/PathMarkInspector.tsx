import type { ReactNode, DragEventHandler } from "react";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";
import type { ExplorerEntry, ExplorerBadge } from "@/components/FileExplorer";
import type { MarkTransferMode } from "../hooks/useMarkTransfer";
import type { usePathMarkExample } from "../hooks/usePathMarkExample";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuFile,
  LuFolder,
  LuFiles,
  LuPencil,
  LuMoreHorizontal,
  LuLayers,
  LuGripVertical,
} from "react-icons/lu";

import { Button, Chip, Radio, RadioGroup } from "@/components/bakaui";
import type { PathMarkType } from "@/sdk/constants";
import { PathMarkSyncStatus } from "@/sdk/constants";
import MarkDescription from "./MarkDescription";
import AddMarkDropdown from "./AddMarkDropdown";

export type MarkBadge = Pick<ExplorerBadge, "label" | "tone" | "title"> & {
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
    <div className="min-w-0 rounded-lg border border-divider bg-content1 p-2.5">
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
          <Chip color={badge.tone} size="sm" variant="flat" classNames={{ content: "truncate" }}>
            {badge.label}
          </Chip>
        </span>
        <div className="flex shrink-0">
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
        className="mt-1 block break-words text-xs text-default-600"
        mark={mark}
        priority={mark.priority}
      />
      <div
        className={
          mark.syncStatus === PathMarkSyncStatus.Failed
            ? "mt-1 text-xs text-danger"
            : "mt-1 text-xs text-default-500"
        }
      >
        {t(`pathMarkConfig.status.${statusKeys[mark.syncStatus] ?? "unknown"}`)} {mark.syncError}
        {mark.priority > 0 && (
          <span className="ml-2">
            {t("common.label.priority")} {mark.priority}
          </span>
        )}
      </div>
      {expanded && (
        <div className="mt-2 flex flex-wrap gap-1 border-t border-divider pt-2">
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
          <Button size="sm" color="danger" variant="light" onPress={() => actions.remove(mark)}>
            {t("common.action.delete")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function ExampleInspector({ example }: { example: ReturnType<typeof usePathMarkExample> }) {
  const { t } = useTranslation();
  const { sample, preview } = example;
  if (!sample) return null;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div>
        <h3 className="font-semibold">{t("pathMarkConfig.inspector.byExample")}</h3>
        <p className="mt-1 break-all text-xs text-default-500">{sample.path}</p>
      </div>
      <RadioGroup
        label={t("pathMarkConfig.markByExample.root.label")}
        value={sample.root.rootPath}
        isDisabled={example.saving}
        onValueChange={(path) => {
          const root = sample.candidates.find((c) => c.rootPath === path);
          if (root) example.choose(root);
        }}
      >
        {sample.candidates.map((root) => (
          <Radio
            key={root.rootPath}
            value={root.rootPath}
            description={t("pathMarkConfig.markByExample.layer", { layer: root.layer })}
          >
            <span className="break-all text-sm">{root.rootPath}</span>
          </Radio>
        ))}
      </RadioGroup>
      <section aria-live="polite" className="rounded-lg bg-default-100 p-3">
        {preview ? (
          <>
            <h4 className="text-sm font-medium">
              {t("pathMarkConfig.inspector.matches", { count: preview.count })}
            </h4>
            {preview.examples.map((path) => (
              <p className="mt-1 break-all text-xs text-default-500" key={path}>
                {path}
              </p>
            ))}
          </>
        ) : example.failed ? (
          <>
            <p className="text-xs text-danger">{t("pathMarkConfig.error.previewFailed")}</p>
            <Button size="sm" variant="light" onPress={example.retry}>
              {t("common.action.retry")}
            </Button>
          </>
        ) : (
          <p className="text-sm">{t("pathMarkConfig.status.loadingPreview")}</p>
        )}
      </section>
      <div className="flex flex-wrap gap-1">
        <Button
          size="sm"
          color="primary"
          isDisabled={!preview}
          isLoading={example.saving}
          onPress={() => void example.save()}
        >
          {t("pathMarkConfig.markByExample.confirm")}
        </Button>
        <Button size="sm" variant="light" isDisabled={example.saving} onPress={example.cancel}>
          {t("common.action.cancel")}
        </Button>
      </div>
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
  actions,
  pathActions,
}: {
  items: InspectorPath[];
  marks: readonly PathMark[];
  canConfigure: boolean;
  add: (type: PathMarkType) => void;
  startExample: () => void;
  actions: Actions;
  pathActions?: ReactNode;
}) {
  const { t } = useTranslation();
  if (!items.length)
    return <p className="text-sm text-default-500">{t("pathMarkConfig.inspector.select")}</p>;
  const multiple = items.length > 1;
  const { entry, path } = items[0];
  const Icon = multiple ? LuFiles : entry.isDirectory ? LuFolder : LuFile;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div>
        <h3 className="flex min-w-0 items-center gap-2 text-base font-semibold">
          <Icon aria-hidden className="shrink-0 text-default-500" />
          <span className="break-all">
            {multiple
              ? t("pathMarkConfig.inspector.selection", { count: items.length })
              : entry.name || path}
          </span>
        </h3>
        <ul className="mt-1 max-h-28 overflow-y-auto text-xs text-default-500">
          {items.map((item) => (
            <li className="break-all" key={item.path}>
              {item.path}
            </li>
          ))}
        </ul>
      </div>
      {!multiple && (
        <section className="min-w-0 border-t border-divider pt-3">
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
      {canConfigure && <AddMarkDropdown onSelect={add} />}
      {!multiple && canConfigure && entry.isDirectory && (
        <Button
          size="sm"
          variant="light"
          color="primary"
          startContent={<LuLayers aria-hidden />}
          onPress={startExample}
        >
          {t("pathMarkConfig.inspector.byExample")}
        </Button>
      )}
      {pathActions}
    </div>
  );
}
