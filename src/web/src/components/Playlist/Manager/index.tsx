"use client";

import type { DragEndEvent } from "@dnd-kit/core";
import type { DestroyableProps } from "@/components/bakaui/types";
import type { EditablePlaylistItem, PlayList, PlaylistResource } from "../utils";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useTranslation } from "react-i18next";
import { AiOutlinePlayCircle, AiOutlinePlus, AiOutlineSearch } from "react-icons/ai";
import { MdPlaylistPlay } from "react-icons/md";

import BatchPlayButton from "../components/BatchPlayButton";
import SortablePlaylistItemList from "../Detail/components/SortablePlaylistItemList";
import { usePlayPlaylist } from "../hooks/usePlayPlaylist";
import {
  PLAYLIST_INTERVAL_PRESETS,
  PLAYLIST_RESOURCE_ADDITIONAL_ITEMS,
  attachItemUids,
  createPlaylistItemUid,
  extractErrorMessage,
  formatIntervalSeconds,
  normalizeInterval,
  stripItemUids,
} from "../utils";

import ResourcePickerDrawer from "./ResourcePickerDrawer";
import SortablePlaylistNavItem from "./SortablePlaylistNavItem";

import { Button, Input, Modal, NumberInput, Spinner, toast } from "@/components/bakaui";
import { useResourceApi } from "@/features/management/resourceContext";
import { PlaylistItemType } from "@/sdk/constants";
import { useUserSideActionsRunHere } from "@/stores/remoteAccess";

export interface PlaylistManagerModalProps extends DestroyableProps {
  initialPlaylistId?: number;
  onPlaylistsChange?: () => void;
}

type DraftState = {
  id: number;
  name: string;
  interval: number;
  order: number;
  items: EditablePlaylistItem[];
};

function createDraftFromPlaylist(pl: PlayList): DraftState {
  return {
    id: pl.id,
    name: pl.name ?? "",
    interval: normalizeInterval(pl.interval, 3000),
    order: pl.order ?? 0,
    items: attachItemUids(pl.items),
  };
}

export default function PlaylistManagerModal({
  initialPlaylistId,
  onPlaylistsChange,
  onDestroyed,
}: PlaylistManagerModalProps) {
  const BApi = useResourceApi();
  const { t } = useTranslation();
  const tRef = useRef(t);

  tRef.current = t;
  const playPlaylist = usePlayPlaylist();
  const canRunNativeActions = useUserSideActionsRunHere();

  const [visible, setVisible] = useState(true);
  const [playlists, setPlaylists] = useState<PlayList[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(initialPlaylistId ?? null);

  const [draft, setDraft] = useState<DraftState | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [resourceMap, setResourceMap] = useState<Record<number, PlaylistResource>>({});
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [navQuery, setNavQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null);
  const [pendingSwitchId, setPendingSwitchId] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const createInputRef = useRef<HTMLInputElement>(null);

  const navSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const loadAllPlaylists = useCallback(
    async (selectTargetId?: number | null) => {
      setLoadingList(true);
      try {
        const rsp = await BApi.playlist.getAllPlaylists();

        if (rsp.code) {
          throw new Error(rsp.message || tRef.current<string>("playlist.label.loadFailed"));
        }
        const list = rsp.data ?? [];

        setPlaylists(list);
        setSelectedId((prev) => {
          const desired = selectTargetId !== undefined ? selectTargetId : prev;

          if (desired != null && list.some((p) => p.id === desired)) return desired;

          return list[0]?.id ?? null;
        });
      } catch (failure) {
        const message = await extractErrorMessage(
          failure,
          tRef.current<string>("playlist.label.loadFailed"),
        );

        toast.danger(tRef.current<string>("playlist.toast.actionFailed", { message }));
      } finally {
        setLoadingList(false);
      }
    },
    [BApi],
  );

  useEffect(() => {
    void loadAllPlaylists(initialPlaylistId);
  }, [loadAllPlaylists, initialPlaylistId]);

  // Load selected playlist details & resource metadata
  const loadSelectedDetail = useCallback(
    async (id: number) => {
      setLoadingDetail(true);
      setDetailError(null);
      setNameError(null);
      setPendingSwitchId(null);

      try {
        const rsp = await BApi.playlist.getPlaylist(id);

        if (rsp.code || !rsp.data) {
          throw new Error(rsp.message || tRef.current<string>("playlist.label.notFound"));
        }

        const pl = rsp.data;

        setDraft(createDraftFromPlaylist(pl));
        setDirty(false);

        const distinctIds = [
          ...new Set(
            (pl.items ?? [])
              .map((item) => item.resourceId)
              .filter((rid): rid is number => rid != null),
          ),
        ];

        if (distinctIds.length > 0) {
          const resRsp = await BApi.resource.getResourcesByKeys({
            ids: distinctIds,
            additionalItems: PLAYLIST_RESOURCE_ADDITIONAL_ITEMS,
          });
          const nextMap: Record<number, PlaylistResource> = {};

          for (const res of resRsp.data ?? []) {
            if (res.id != null) nextMap[res.id] = res;
          }
          setResourceMap((prev) => ({ ...prev, ...nextMap }));
        }
      } catch (failure) {
        const message = await extractErrorMessage(
          failure,
          tRef.current<string>("playlist.label.loadFailed"),
        );

        setDetailError(message);
        setDraft(null);
      } finally {
        setLoadingDetail(false);
      }
    },
    [BApi],
  );

  useEffect(() => {
    if (selectedId == null) {
      setDraft(null);
      setDirty(false);
      setDetailError(null);

      return;
    }
    void loadSelectedDetail(selectedId);
  }, [selectedId, loadSelectedDetail]);

  useEffect(() => {
    if (createOpen) {
      window.setTimeout(() => createInputRef.current?.focus(), 20);
    }
  }, [createOpen]);

  const filteredPlaylists = useMemo(() => {
    const q = navQuery.trim().toLowerCase();

    if (!q) return playlists;

    return playlists.filter((pl) => (pl.name ?? "").toLowerCase().includes(q));
  }, [playlists, navQuery]);

  const existingResourceIds = useMemo(() => {
    const ids = new Set<number>();

    for (const item of draft?.items ?? []) {
      if (item.resourceId != null) ids.add(item.resourceId);
    }

    return ids;
  }, [draft?.items]);

  const requestSelectPlaylist = (id: number) => {
    if (id === selectedId) return;
    setConfirmingDeleteId(null);
    if (dirty) {
      setPendingSwitchId(id);

      return;
    }
    setPickerOpen(false);
    setSelectedId(id);
  };

  const handleCreatePlaylist = async () => {
    const trimmed = createName.trim();

    if (!trimmed) {
      setCreateError(t<string>("playlist.label.nameRequired"));

      return;
    }
    if (playlists.some((p) => (p.name ?? "").trim() === trimmed)) {
      setCreateError(t<string>("playlist.label.duplicateName", { name: trimmed }));

      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      const rsp = (await BApi.playlist.addPlaylist({ name: trimmed })) as {
        code?: number;
        message?: string;
        data?: { id?: number };
      };

      if (rsp.code) {
        setCreateError(rsp.message || t<string>("playlist.label.loadFailed"));

        return;
      }

      const createdId = rsp.data?.id;

      setCreateName("");
      setCreateOpen(false);
      toast.success(t<string>("playlist.toast.created", { name: trimmed }));
      await loadAllPlaylists(createdId ?? undefined);
      onPlaylistsChange?.();
    } catch (failure) {
      const message = await extractErrorMessage(failure, t<string>("playlist.label.loadFailed"));

      setCreateError(message);
    } finally {
      setCreating(false);
    }
  };

  const handleDeletePlaylist = async (id: number) => {
    try {
      const rsp = await BApi.playlist.deletePlaylist(id);

      if (rsp.code) {
        throw new Error(rsp.message || t<string>("playlist.label.loadFailed"));
      }
      setConfirmingDeleteId(null);
      if (selectedId === id) {
        setDirty(false);
        setPickerOpen(false);
      }
      toast.success(t<string>("playlist.toast.deleted"));
      const nextTarget =
        selectedId === id ? (playlists.find((p) => p.id !== id)?.id ?? null) : selectedId;

      await loadAllPlaylists(nextTarget);
      onPlaylistsChange?.();
    } catch (failure) {
      const message = await extractErrorMessage(failure, t<string>("playlist.label.loadFailed"));

      toast.danger(t<string>("playlist.toast.actionFailed", { message }));
    }
  };

  const handleNavDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over || active.id === over.id) return;
    const oldIndex = playlists.findIndex((p) => p.id === active.id);
    const newIndex = playlists.findIndex((p) => p.id === over.id);

    if (oldIndex < 0 || newIndex < 0) return;

    const reordered = arrayMove(playlists, oldIndex, newIndex).map((pl, index) => ({
      ...pl,
      order: index,
    }));
    const previous = playlists;

    setPlaylists(reordered);
    if (draft) {
      const updatedSelected = reordered.find((p) => p.id === draft.id);

      if (updatedSelected) {
        setDraft((prev) => (prev ? { ...prev, order: updatedSelected.order } : prev));
      }
    }

    try {
      const changed = reordered.filter((pl) => {
        const orig = previous.find((p) => p.id === pl.id);

        return orig && orig.order !== pl.order;
      });

      const results = await Promise.all(
        changed.map((pl) => BApi.playlist.patchPlaylist(pl.id, { order: pl.order })),
      );
      const failed = results.find((r) => r.code);

      if (failed) {
        throw new Error(failed.message || t<string>("playlist.label.loadFailed"));
      }
      onPlaylistsChange?.();
    } catch (failure) {
      setPlaylists(previous);
      const message = await extractErrorMessage(failure, t<string>("playlist.label.loadFailed"));

      toast.danger(t<string>("playlist.toast.actionFailed", { message }));
    }
  };

  const validateDraftName = (candidate: string, currentId: number): string | null => {
    const trimmed = candidate.trim();

    if (!trimmed) return t<string>("playlist.label.nameRequired");
    if (playlists.some((p) => p.id !== currentId && (p.name ?? "").trim() === trimmed)) {
      return t<string>("playlist.label.duplicateName", { name: trimmed });
    }

    return null;
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    const validationError = validateDraftName(draft.name, draft.id);

    if (validationError) {
      setNameError(validationError);

      return;
    }

    setSaving(true);
    setNameError(null);
    const trimmedName = draft.name.trim();
    const payload: PlayList = {
      id: draft.id,
      name: trimmedName,
      interval: normalizeInterval(draft.interval, 0),
      order: draft.order,
      items: stripItemUids(draft.items),
    };

    try {
      const rsp = await BApi.playlist.putPlaylist(draft.id, payload);

      if (rsp.code) {
        throw new Error(rsp.message || t<string>("playlist.label.loadFailed"));
      }

      setDraft((prev) =>
        prev ? { ...prev, name: trimmedName, interval: payload.interval } : prev,
      );
      setDirty(false);
      setPendingSwitchId(null);
      setPlaylists((prev) => prev.map((p) => (p.id === payload.id ? { ...p, ...payload } : p)));
      toast.success(t<string>("playlist.toast.saved"));
      onPlaylistsChange?.();
    } catch (failure) {
      const message = await extractErrorMessage(failure, t<string>("playlist.label.loadFailed"));

      setNameError(message);
      toast.danger(t<string>("playlist.toast.actionFailed", { message }));
    } finally {
      setSaving(false);
    }
  };

  const handleDiscardDraft = () => {
    if (selectedId == null) return;
    setPendingSwitchId(null);
    void loadSelectedDetail(selectedId);
  };

  const handleAddResourceToDraft = useCallback(
    (resource: PlaylistResource) => {
      if (!draft) return;
      setResourceMap((prev) => ({ ...prev, [resource.id]: resource }));
      setDraft((prev) => {
        if (!prev) return prev;

        return {
          ...prev,
          items: [
            ...prev.items,
            {
              _uid: createPlaylistItemUid(),
              type: PlaylistItemType.Resource,
              resourceId: resource.id,
            },
          ],
        };
      });
      setDirty(true);
      toast.success(t<string>("playlist.toast.addedToPlaylist", { name: draft.name }));
    },
    [draft, t],
  );

  const handlePlayCurrent = () => {
    if (!draft) return;
    void playPlaylist({
      id: draft.id,
      name: draft.name.trim() || draft.name,
      interval: normalizeInterval(draft.interval, 3000),
      order: draft.order,
      items: stripItemUids(draft.items),
    });
  };

  return (
    <Modal
      classNames={{
        base: "max-w-[920px] w-[92vw]",
        header: "border-b border-default-200/80 py-3 px-4",
        body: "p-0 overflow-hidden",
      }}
      footer={false}
      size="5xl"
      title={
        <div className="flex items-center gap-2">
          <MdPlaylistPlay aria-hidden className="text-xl text-primary" />
          <span>{t<string>("playlist.label.manageTitle")}</span>
          <span className="rounded-full bg-default-100 px-2 py-0.5 text-xs font-normal text-default-500">
            {t<string>("playlist.label.countBadge", { count: playlists.length })}
          </span>
        </div>
      }
      visible={visible}
      onClose={() => setVisible(false)}
      onDestroyed={onDestroyed}
    >
      <div className="grid h-[70vh] min-h-[460px] max-h-[680px] grid-cols-1 md:grid-cols-[230px_1fr]">
        {/* Left Master Column */}
        <div className="flex min-h-0 flex-col border-b border-default-200/80 bg-default-50/40 p-2.5 md:border-b-0 md:border-r">
          <div className="mb-2 flex items-center gap-1.5">
            <Button
              className="flex-1 justify-center"
              color="primary"
              size="sm"
              startContent={<AiOutlinePlus aria-hidden />}
              variant="flat"
              onPress={() => {
                setCreateOpen((prev) => !prev);
                setCreateError(null);
              }}
            >
              {t<string>("playlist.action.newPlaylist")}
            </Button>
          </div>

          {createOpen && (
            <div className="mb-2 flex flex-col gap-1.5 rounded-lg border border-primary/40 bg-content1 p-2">
              <Input
                ref={createInputRef}
                aria-label={t<string>("playlist.label.name")}
                errorMessage={createError ?? undefined}
                isInvalid={Boolean(createError)}
                placeholder={t<string>("playlist.label.enterName")}
                size="sm"
                value={createName}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleCreatePlaylist();
                  } else if (e.key === "Escape") {
                    setCreateOpen(false);
                    setCreateError(null);
                  }
                }}
                onValueChange={(val) => {
                  setCreateName(val);
                  if (createError) setCreateError(null);
                }}
              />
              <div className="flex justify-end gap-1">
                <Button
                  size="sm"
                  variant="light"
                  onPress={() => {
                    setCreateOpen(false);
                    setCreateError(null);
                  }}
                >
                  {t<string>("common.action.cancel")}
                </Button>
                <Button
                  color="primary"
                  isLoading={creating}
                  size="sm"
                  onPress={() => void handleCreatePlaylist()}
                >
                  {t<string>("playlist.action.create")}
                </Button>
              </div>
            </div>
          )}

          {playlists.length > 6 && (
            <div className="mb-2">
              <Input
                isClearable
                aria-label={t<string>("playlist.label.searchPlaylists")}
                placeholder={t<string>("playlist.label.searchPlaylists")}
                size="sm"
                startContent={<AiOutlineSearch aria-hidden className="text-default-400" />}
                value={navQuery}
                onClear={() => setNavQuery("")}
                onValueChange={setNavQuery}
              />
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {loadingList ? (
              <div className="flex justify-center py-8">
                <Spinner size="sm" />
              </div>
            ) : filteredPlaylists.length === 0 ? (
              <div className="py-8 text-center text-xs text-default-400">
                {t<string>("playlist.label.noPlaylists")}
              </div>
            ) : (
              <DndContext
                collisionDetection={closestCenter}
                sensors={navSensors}
                onDragEnd={(e) => void handleNavDragEnd(e)}
              >
                <SortableContext
                  items={filteredPlaylists.map((p) => p.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="flex flex-col gap-0.5">
                    {filteredPlaylists.map((pl) => (
                      <SortablePlaylistNavItem
                        key={pl.id}
                        disableDrag={Boolean(navQuery.trim())}
                        isConfirmingDelete={confirmingDeleteId === pl.id}
                        isSelected={pl.id === selectedId}
                        playlist={pl}
                        onAskDelete={() => setConfirmingDeleteId(pl.id)}
                        onCancelDelete={() => setConfirmingDeleteId(null)}
                        onConfirmDelete={() => void handleDeletePlaylist(pl.id)}
                        onSelect={() => requestSelectPlaylist(pl.id)}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            )}
          </div>

          {playlists.length > 1 && !navQuery.trim() && (
            <div className="mt-1.5 border-t border-default-200/60 px-1 pt-1.5 text-[11px] text-default-400">
              {t<string>("playlist.label.reorderHint")}
            </div>
          )}
        </div>

        {/* Right Detail Editor Column */}
        <div className="relative flex min-h-0 min-w-0 flex-col">
          {loadingDetail ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-sm text-default-500">
              <Spinner size="sm" />
              <span>{t<string>("playlist.label.loading")}</span>
            </div>
          ) : detailError ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-sm text-danger">{detailError}</p>
              {selectedId != null && (
                <Button
                  size="sm"
                  variant="flat"
                  onPress={() => void loadSelectedDetail(selectedId)}
                >
                  {t<string>("common.action.retry")}
                </Button>
              )}
            </div>
          ) : !draft ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-default-400">
              <span>{t<string>("playlist.label.selectOrCreate")}</span>
            </div>
          ) : (
            <>
              {pendingSwitchId != null && (
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-warning/40 bg-warning/10 px-4 py-2 text-xs text-warning-700 dark:text-warning">
                  <span>{t<string>("playlist.label.switchUnsavedPrompt")}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button size="sm" variant="light" onPress={() => setPendingSwitchId(null)}>
                      {t<string>("common.action.cancel")}
                    </Button>
                    <Button
                      color="warning"
                      size="sm"
                      variant="flat"
                      onPress={() => {
                        const target = pendingSwitchId;

                        setPendingSwitchId(null);
                        setDirty(false);
                        setPickerOpen(false);
                        setSelectedId(target);
                      }}
                    >
                      {t<string>("playlist.action.discardChanges")}
                    </Button>
                  </div>
                </div>
              )}

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                {/* Playlist Header & Play Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-semibold text-foreground">
                      {draft.name.trim() || t<string>("playlist.label.creating")}
                    </h3>
                    <p className="text-xs text-default-500">
                      {t<string>("playlist.label.summary", {
                        count: draft.items.length,
                        interval: formatIntervalSeconds(draft.interval),
                      })}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      color="success"
                      isDisabled={draft.items.length === 0}
                      size="sm"
                      startContent={<AiOutlinePlayCircle aria-hidden className="text-base" />}
                      variant="flat"
                      onPress={handlePlayCurrent}
                    >
                      {t<string>("playlist.action.playInBrowser")}
                    </Button>
                    {canRunNativeActions && draft.items.length > 0 && !dirty && (
                      <BatchPlayButton playlistId={draft.id} />
                    )}
                  </div>
                </div>

                {/* Metadata Editor */}
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-default-200/80 bg-default-50/40 p-3 sm:grid-cols-[1fr_210px]">
                  <Input
                    errorMessage={nameError ?? undefined}
                    isInvalid={Boolean(nameError)}
                    label={t<string>("playlist.label.name")}
                    placeholder={t<string>("playlist.label.enterName")}
                    size="sm"
                    value={draft.name}
                    onValueChange={(val) => {
                      setDraft((prev) => (prev ? { ...prev, name: val } : prev));
                      setDirty(true);
                      if (nameError) setNameError(validateDraftName(val, draft.id));
                    }}
                  />
                  <div>
                    <NumberInput
                      endContent={<span className="text-xs text-default-400">ms</span>}
                      label={t<string>("playlist.label.interval")}
                      minValue={0}
                      size="sm"
                      step={500}
                      value={draft.interval}
                      onValueChange={(val) => {
                        setDraft((prev) =>
                          prev ? { ...prev, interval: normalizeInterval(val, 0) } : prev,
                        );
                        setDirty(true);
                      }}
                    />
                    <div className="mt-1.5 flex items-center gap-1">
                      {PLAYLIST_INTERVAL_PRESETS.map((ms) => (
                        <Button
                          key={ms}
                          className="h-5 min-w-0 px-1.5 text-[11px]"
                          color={draft.interval === ms ? "primary" : "default"}
                          size="sm"
                          variant={draft.interval === ms ? "flat" : "light"}
                          onPress={() => {
                            setDraft((prev) => (prev ? { ...prev, interval: ms } : prev));
                            setDirty(true);
                          }}
                        >
                          {ms / 1000}s
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Items Section */}
                <div className="overflow-hidden rounded-xl border border-default-200/80 bg-content1">
                  <div className="flex items-center justify-between gap-2 border-b border-default-200/70 bg-default-50/60 px-3 py-2">
                    <span className="text-xs font-medium text-default-600">
                      {t<string>("playlist.label.itemsTitle", { count: draft.items.length })}
                    </span>
                    <Button
                      color="primary"
                      size="sm"
                      startContent={<AiOutlinePlus aria-hidden />}
                      variant="flat"
                      onPress={() => setPickerOpen(true)}
                    >
                      {t<string>("playlist.action.addResources")}
                    </Button>
                  </div>

                  {draft.items.length === 0 ? (
                    <div className="px-4 py-10 text-center text-xs text-default-400">
                      {t<string>("playlist.label.emptyItems")}
                    </div>
                  ) : (
                    <SortablePlaylistItemList
                      items={draft.items}
                      resources={resourceMap}
                      onRemove={(uid) => {
                        setDraft((prev) =>
                          prev
                            ? { ...prev, items: prev.items.filter((item) => item._uid !== uid) }
                            : prev,
                        );
                        setDirty(true);
                      }}
                      onReorder={(nextItems) => {
                        setDraft((prev) => (prev ? { ...prev, items: nextItems } : prev));
                        setDirty(true);
                      }}
                    />
                  )}
                </div>
              </div>

              {/* Sticky Footer Bar */}
              <div className="flex shrink-0 items-center justify-between gap-2 border-t border-default-200/80 bg-default-50/40 px-4 py-2.5">
                <span
                  className={`text-xs ${dirty ? "font-medium text-warning-600 dark:text-warning" : "text-default-400"}`}
                >
                  {dirty
                    ? t<string>("playlist.label.unsavedChanges")
                    : t<string>("playlist.label.allSaved")}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    isDisabled={!dirty || saving}
                    size="sm"
                    variant="light"
                    onPress={handleDiscardDraft}
                  >
                    {t<string>("playlist.action.discardChanges")}
                  </Button>
                  <Button
                    color="primary"
                    isDisabled={!dirty}
                    isLoading={saving}
                    size="sm"
                    onPress={() => void handleSaveDraft()}
                  >
                    {t<string>("playlist.action.saveChanges")}
                  </Button>
                </div>
              </div>

              {/* Slide-Over Resource Search Picker (Scenario 3) */}
              {pickerOpen && (
                <ResourcePickerDrawer
                  existingResourceIds={existingResourceIds}
                  playlistName={draft.name.trim() || t<string>("playlist.label.title")}
                  onAddResource={handleAddResourceToDraft}
                  onClose={() => setPickerOpen(false)}
                />
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
