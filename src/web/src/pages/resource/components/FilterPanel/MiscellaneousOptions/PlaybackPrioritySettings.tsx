import type { ManagementSource } from "@/features/management/api";
import type { PlaybackMethod } from "@/features/playback/playbackPriority";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  LuArrowDown,
  LuArrowUp,
  LuFolderOpen,
  LuGripVertical,
  LuLink,
  LuMonitor,
  LuPlay,
} from "react-icons/lu";

import { Button as DragButton } from "@/components/bakaui";
import { Button } from "@/components/bakaui-next/base";
import { useResourceSettingsFeedback } from "./resourceSettingsState";
import { clientApi } from "@/core/clientApi";
import { managedServerApi } from "@/features/federation/serverApi";
import { PATH_MAPPINGS_SAVED_EVENT } from "@/features/federation/managedPathMappingTarget";
import { useResourceOwner } from "@/features/management/resourceContext";
import {
  DEFAULT_PLAYBACK_PRIORITY,
  playbackMethodAvailability,
  usePlaybackPriority,
} from "@/features/playback/playbackPriority";
import { ClientMode } from "@/sdk/constants";
import { useRemoteAccessStore, useUserSideActionsRunHere } from "@/stores/remoteAccess";
import { isDesktopAppWindow } from "@/utils/clientSurface";

const icons = {
  localNative: LuMonitor,
  remoteHttp: LuLink,
  remoteMapped: LuFolderOpen,
  builtIn: LuPlay,
};

function PriorityRow({
  method,
  index,
  count,
  available,
  busy,
  onMove,
}: {
  method: PlaybackMethod;
  index: number;
  count: number;
  available: boolean;
  busy: boolean;
  onMove: (offset: number) => void;
}) {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: method, disabled: busy });
  const label = t(`resource.playOrder.${method}.name`);
  const Icon = icons[method];
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`behavior-priority-row ${isDragging ? "z-10 bg-content2" : ""}`}
    >
      <DragButton
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        onKeyDown={(event) => {
          listeners?.onKeyDown?.(event);
          // After lifting the row, dnd-kit listens on the document for move and drop.
          if ("continuePropagation" in event) event.continuePropagation();
        }}
        onPressStart={(event) => event.continuePropagation()}
        isIconOnly
        size="sm"
        variant="light"
        isDisabled={busy}
        className="h-8 w-6 min-w-6 touch-none cursor-grab text-default-500 active:cursor-grabbing"
        aria-label={t("resource.playOrder.drag", { name: label })}
      >
        <LuGripVertical aria-hidden size={16} />
      </DragButton>
      <span aria-hidden className="w-3 shrink-0 text-center text-xs tabular-nums text-default-500">
        {index + 1}
      </span>
      <Icon
        aria-hidden
        size={17}
        className={`behavior-method-icon shrink-0 ${available ? "text-primary" : "text-default-400"}`}
      />
      <div className={`min-w-0 flex-1 ${available ? "" : "text-default-500"}`}>
        <span className="text-sm font-medium">{label}</span>
        {!available && (
          <span className="behavior-unavailable">{t("resource.playOrder.unavailable")}</span>
        )}
        <p className="m-0 mt-0.5 text-xs leading-5 text-default-500">
          {t(`resource.playOrder.${method}.description`)}
        </p>
      </div>
      <div className="behavior-order-controls">
        <Button
          iconOnly
          size="sm"
          intent="ghost"
          className="h-7 w-7 min-w-7"
          isDisabled={busy || index === 0}
          aria-label={t("resource.playOrder.up", { name: label })}
          onPress={() => onMove(-1)}
        >
          <LuArrowUp aria-hidden />
        </Button>
        <Button
          iconOnly
          size="sm"
          intent="ghost"
          className="h-7 w-7 min-w-7"
          isDisabled={busy || index === count - 1}
          aria-label={t("resource.playOrder.down", { name: label })}
          onPress={() => onMove(1)}
        >
          <LuArrowDown aria-hidden />
        </Button>
      </div>
    </li>
  );
}

export default function PlaybackPrioritySettings({
  sources,
}: {
  sources?: readonly ManagementSource[];
}) {
  const { t } = useTranslation();
  const owner = useResourceOwner();
  const mode = useRemoteAccessStore((s) => s.clientMode);
  const serverId = useRemoteAccessStore((s) => s.serverId);
  const actionsRunHere = useUserSideActionsRunHere();
  const desktop = actionsRunHere && isDesktopAppWindow();
  const selected = sources ?? (owner ? [owner] : undefined);
  const includesLocal = selected?.some((source) => source.isLocal) ?? true;
  const relay = mode === ClientMode.PureClient;
  const local = !relay && includesLocal;
  const remoteIds = JSON.stringify(
    relay
      ? includesLocal && serverId
        ? [serverId]
        : []
      : (selected ?? [])
          .filter((source) => !source.isLocal)
          .map((source) => source.serverId)
          .sort(),
  );
  const remote = remoteIds !== "[]";
  const [mapping, setMapping] = useState<{ key: string; known: boolean; any: boolean }>();
  const mappingKey = JSON.stringify([relay, remoteIds]);
  useEffect(() => {
    if (!desktop || !remote) return;
    let latest: AbortController | undefined;
    const refresh = async () => {
      latest?.abort();
      const request = new AbortController();
      latest = request;
      const ids = JSON.parse(remoteIds) as string[];
      try {
        const view = relay
          ? await clientApi.status(request.signal)
          : await managedServerApi.list(false, request.signal);
        if (!request.signal.aborted)
          setMapping({
            key: mappingKey,
            known: true,
            any: view.servers.some(
              (server) => ids.includes(server.serverId) && server.pathMappings.length > 0,
            ),
          });
      } catch {
        if (!request.signal.aborted) setMapping({ key: mappingKey, known: false, any: false });
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(PATH_MAPPINGS_SAVED_EVENT, refresh);
    return () => {
      latest?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener(PATH_MAPPINGS_SAVED_EVENT, refresh);
    };
  }, [desktop, remote, relay, mappingKey, remoteIds]);

  const priority = usePlaybackPriority();
  const feedback = useResourceSettingsFeedback();
  const [pending, setPending] = useState<PlaybackMethod[]>();
  const saving = useRef(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const order = pending ?? priority.order;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const save = async (next: PlaybackMethod[]) => {
    if (!priority.ready || saving.current) return;
    saving.current = true;
    setPending(next);
    setSaveFailed(false);
    try {
      await feedback(priority.save(next));
    } catch {
      setSaveFailed(true);
    } finally {
      saving.current = false;
      setPending(undefined);
    }
  };
  const move = (from: number, to: number) => {
    if (from >= 0 && to >= 0 && to < order.length && from !== to)
      void save(arrayMove([...order], from, to));
  };
  const atDefault = order.every((method, index) => method === DEFAULT_PLAYBACK_PRIORITY[index]);

  return (
    <section aria-label={t("resource.playOrder.title")}>
      <div className="behavior-section-heading">
        <h3>{t("resource.settings.playback.order")}</h3>
        <Button
          size="sm"
          intent="secondary"
          isDisabled={!priority.ready || !!pending || atDefault}
          onPress={() => void save([...DEFAULT_PLAYBACK_PRIORITY])}
        >
          {t("resource.settings.playback.restore")}
        </Button>
      </div>
      <p className="behavior-setting-hint">{t("resource.playOrder.description")}</p>
      {priority.error && (
        <div role="alert" className="text-sm text-danger">
          {t("resource.playOrder.loadError")}{" "}
          <Button size="sm" intent="ghost" onPress={() => void priority.reload()}>
            {t("management.retry")}
          </Button>
        </div>
      )}
      {saveFailed && (
        <p role="alert" className="m-0 text-sm text-danger">
          {t("resource.playOrder.saveError")}
        </p>
      )}
      {desktop && remote && mapping?.key === mappingKey && !mapping.known && (
        <p role="status" className="m-0 text-xs text-default-500">
          {t("resource.playOrder.mappingUnknown")}
        </p>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (over)
            void move(
              order.indexOf(active.id as PlaybackMethod),
              order.indexOf(over.id as PlaybackMethod),
            );
        }}
      >
        <SortableContext items={[...order]} strategy={verticalListSortingStrategy}>
          <ol className="m-0 mt-2 flex list-none flex-col p-0">
            {order.map((method, index) => (
              <PriorityRow
                key={method}
                method={method}
                index={index}
                count={order.length}
                busy={!priority.ready || !!pending}
                available={playbackMethodAvailability(method, {
                  desktop,
                  remote: method === "localNative" ? !local : remote,
                  hasMappings: mapping?.key === mappingKey && mapping.any,
                })}
                onMove={(offset) => void move(index, index + offset)}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
    </section>
  );
}
