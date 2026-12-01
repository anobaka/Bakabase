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

import { Button } from "@/components/bakaui";
import { clientApi } from "@/core/clientApi";
import { managedServerApi } from "@/features/federation/serverApi";
import { PATH_MAPPINGS_SAVED_EVENT } from "@/features/federation/managedPathMappingTarget";
import { useResourceOwner } from "@/features/management/resourceContext";
import {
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
      className={`flex min-w-0 items-center gap-2 rounded-lg border border-divider px-2 py-2 ${isDragging ? "relative z-10 bg-content2" : "bg-content1"}`}
    >
      <Button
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
      </Button>
      <span aria-hidden className="w-3 shrink-0 text-center text-xs tabular-nums text-default-500">
        {index + 1}
      </span>
      <Icon
        aria-hidden
        size={17}
        className={available ? "shrink-0 text-primary" : "shrink-0 text-default-400"}
      />
      <div className={`min-w-0 flex-1 ${available ? "" : "text-default-500"}`}>
        <span className="text-sm font-medium">{label}</span>
        {!available && (
          <span className="ml-2 text-xs text-default-500">
            {t("resource.playOrder.unavailable")}
          </span>
        )}
        <p className="m-0 mt-0.5 text-xs leading-5 text-default-500">
          {t(`resource.playOrder.${method}.description`)}
        </p>
      </div>
      <div className="flex shrink-0 flex-col sm:flex-row">
        <Button
          isIconOnly
          size="sm"
          variant="light"
          className="h-7 w-7 min-w-7"
          isDisabled={busy || index === 0}
          aria-label={t("resource.playOrder.up", { name: label })}
          onPress={() => onMove(-1)}
        >
          <LuArrowUp aria-hidden />
        </Button>
        <Button
          isIconOnly
          size="sm"
          variant="light"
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
  const [pending, setPending] = useState<PlaybackMethod[]>();
  const saving = useRef(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const order = pending ?? priority.order;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const move = async (from: number, to: number) => {
    if (
      !priority.ready ||
      saving.current ||
      from < 0 ||
      to < 0 ||
      to >= order.length ||
      from === to
    )
      return;
    const next = arrayMove([...order], from, to);
    saving.current = true;
    setPending(next);
    setSaveFailed(false);
    try {
      await priority.save(next);
    } catch {
      setSaveFailed(true);
    } finally {
      saving.current = false;
      setPending(undefined);
    }
  };

  return (
    <section aria-label={t("resource.playOrder.title")} className="flex flex-col gap-3 py-1">
      <div>
        <h3 className="m-0 text-base font-semibold">{t("resource.playOrder.title")}</h3>
        <p className="m-0 mt-1 text-sm text-default-600">{t("resource.playOrder.description")}</p>
      </div>
      {priority.error && (
        <div role="alert" className="text-sm text-danger">
          {t("resource.playOrder.loadError")}{" "}
          <Button size="sm" variant="light" onPress={() => void priority.reload()}>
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
          <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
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
