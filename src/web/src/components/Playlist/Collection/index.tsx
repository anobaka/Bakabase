"use client";

import type { PlayList, PlaylistResource } from "../utils";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AiOutlineCheck,
  AiOutlineDelete,
  AiOutlineEdit,
  AiOutlinePlayCircle,
  AiOutlinePlus,
  AiOutlineSearch,
  AiOutlineSetting,
} from "react-icons/ai";

import BatchPlayButton from "../components/BatchPlayButton";
import PlaylistItemThumbnail from "../components/PlaylistItemThumbnail";
import { usePlayPlaylist } from "../hooks/usePlayPlaylist";
import PlaylistManagerModal from "../Manager";
import {
  PLAYLIST_RESOURCE_ADDITIONAL_ITEMS,
  extractErrorMessage,
  formatIntervalSeconds,
  normalizeInterval,
} from "../utils";

import { Button, Divider, Input, Spinner, Tooltip, toast } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useResourceApi } from "@/features/management/resourceContext";
import { PlaylistItemType } from "@/sdk/constants";
import { useUserSideActionsRunHere } from "@/stores/remoteAccess";

type Props = {
  addingResourceId?: number;
  onRequestClose?: () => void;
};

const Collection = ({ addingResourceId, onRequestClose }: Props) => {
  const BApi = useResourceApi();
  const { t } = useTranslation();
  const tRef = useRef(t);

  tRef.current = t;
  const { createPortal } = useBakabaseContext();
  const playPlaylist = usePlayPlaylist();
  const canRunNativeActions = useUserSideActionsRunHere();

  const [playlists, setPlaylists] = useState<PlayList[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [coverResources, setCoverResources] = useState<Record<number, PlaylistResource>>({});

  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null);
  const [busyPlaylistId, setBusyPlaylistId] = useState<number | null>(null);

  const createInputRef = useRef<HTMLInputElement>(null);

  const loadPlaylists = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const rsp = await BApi.playlist.getAllPlaylists();

      if (rsp.code) {
        throw new Error(rsp.message || tRef.current<string>("playlist.label.loadFailed"));
      }
      const list = rsp.data ?? [];

      setPlaylists(list);

      const firstResourceIds = [
        ...new Set(
          list
            .map((pl) => pl.items?.find((item) => item.resourceId != null)?.resourceId)
            .filter((rid): rid is number => rid != null),
        ),
      ];

      if (firstResourceIds.length > 0) {
        BApi.resource
          .getResourcesByKeys({
            ids: firstResourceIds,
            additionalItems: PLAYLIST_RESOURCE_ADDITIONAL_ITEMS,
          })
          .then((resRsp) => {
            const map: Record<number, PlaylistResource> = {};

            for (const res of resRsp.data ?? []) {
              if (res.id != null) map[res.id] = res;
            }
            setCoverResources(map);
          })
          .catch(() => {
            // Non-critical thumbnail enhancement
          });
      } else {
        setCoverResources({});
      }
    } catch (failure) {
      const message = await extractErrorMessage(
        failure,
        tRef.current<string>("playlist.label.loadFailed"),
      );

      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [BApi]);

  useEffect(() => {
    void loadPlaylists();
  }, [loadPlaylists]);

  useEffect(() => {
    if (createOpen) {
      window.setTimeout(() => createInputRef.current?.focus(), 20);
    }
  }, [createOpen]);

  const filteredPlaylists = useMemo(() => {
    const q = query.trim().toLowerCase();

    if (!q) return playlists;

    return playlists.filter((pl) => (pl.name ?? "").toLowerCase().includes(q));
  }, [playlists, query]);

  const openManager = useCallback(
    (initialPlaylistId?: number) => {
      onRequestClose?.();
      createPortal(PlaylistManagerModal, {
        initialPlaylistId,
        onPlaylistsChange: () => {
          void loadPlaylists();
        },
      });
    },
    [createPortal, loadPlaylists, onRequestClose],
  );

  const addResourceToPlaylist = useCallback(
    async (pl: PlayList, resourceId: number) => {
      setBusyPlaylistId(pl.id);
      try {
        const updated: PlayList = {
          ...pl,
          interval: normalizeInterval(pl.interval, 3000),
          items: [
            ...(pl.items ?? []),
            {
              resourceId,
              type: PlaylistItemType.Resource,
            },
          ],
        };
        const rsp = await BApi.playlist.putPlaylist(pl.id, updated);

        if (rsp.code) {
          throw new Error(rsp.message || t<string>("playlist.label.loadFailed"));
        }
        setPlaylists((prev) => prev.map((item) => (item.id === pl.id ? updated : item)));
        toast.success(t<string>("playlist.toast.addedToPlaylist", { name: pl.name }));
        void loadPlaylists();
      } catch (failure) {
        const message = await extractErrorMessage(failure, t<string>("playlist.label.loadFailed"));

        toast.danger(t<string>("playlist.toast.actionFailed", { message }));
      } finally {
        setBusyPlaylistId(null);
      }
    },
    [BApi, loadPlaylists, t],
  );

  const handleInlineCreate = async () => {
    const trimmed = createName.trim();

    if (!trimmed) {
      setCreateError(t<string>("playlist.label.nameRequired"));

      return;
    }
    if (playlists.some((pl) => (pl.name ?? "").trim() === trimmed)) {
      setCreateError(t<string>("playlist.label.duplicateName", { name: trimmed }));

      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      const rsp = (await BApi.playlist.addPlaylist({ name: trimmed })) as {
        code?: number;
        message?: string;
        data?: { id?: number; order?: number; interval?: number };
      };

      if (rsp.code) {
        setCreateError(rsp.message || t<string>("playlist.label.loadFailed"));

        return;
      }

      const createdId = rsp.data?.id;

      if (addingResourceId != null && createdId != null) {
        const putRsp = await BApi.playlist.putPlaylist(createdId, {
          id: createdId,
          name: trimmed,
          interval: normalizeInterval(rsp.data?.interval, 3000),
          order: rsp.data?.order ?? playlists.length,
          items: [{ resourceId: addingResourceId, type: PlaylistItemType.Resource }],
        });

        if (putRsp.code) {
          throw new Error(putRsp.message || t<string>("playlist.label.loadFailed"));
        }
        toast.success(t<string>("playlist.toast.createdAndAdded", { name: trimmed }));
      } else {
        toast.success(t<string>("playlist.toast.created", { name: trimmed }));
      }

      setCreateName("");
      setCreateOpen(false);
      await loadPlaylists();
    } catch (failure) {
      const message = await extractErrorMessage(failure, t<string>("playlist.label.loadFailed"));

      setCreateError(message);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: number) => {
    setBusyPlaylistId(id);
    try {
      const rsp = await BApi.playlist.deletePlaylist(id);

      if (rsp.code) {
        throw new Error(rsp.message || t<string>("playlist.label.loadFailed"));
      }
      setConfirmingDeleteId(null);
      setPlaylists((prev) => prev.filter((pl) => pl.id !== id));
      toast.success(t<string>("playlist.toast.deleted"));
    } catch (failure) {
      const message = await extractErrorMessage(failure, t<string>("playlist.label.loadFailed"));

      toast.danger(t<string>("playlist.toast.actionFailed", { message }));
    } finally {
      setBusyPlaylistId(null);
    }
  };

  return (
    <div className="flex w-full min-w-[290px] flex-col gap-2.5 p-2.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm font-semibold text-foreground">
            {t<string>(
              addingResourceId != null ? "playlist.label.addToTitle" : "playlist.label.title",
            )}
          </span>
          <span className="rounded-full bg-default-100 px-2 py-0.5 text-[11px] text-default-500">
            {playlists.length}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            className="h-7 min-w-0 px-2.5 text-xs"
            color="primary"
            size="sm"
            startContent={<AiOutlinePlus aria-hidden className="text-sm" />}
            variant="flat"
            onPress={() => {
              setCreateOpen((prev) => !prev);
              setCreateError(null);
            }}
          >
            {t<string>("playlist.action.create")}
          </Button>
          {addingResourceId == null && (
            <Tooltip content={t<string>("playlist.label.manageTitle")} delay={300}>
              <Button
                className="h-7 min-w-0 px-2 text-xs text-default-600"
                size="sm"
                startContent={<AiOutlineSetting aria-hidden className="text-sm" />}
                variant="light"
                onPress={() => openManager(playlists[0]?.id)}
              >
                {t<string>("playlist.action.manage")}
              </Button>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Inline Quick Create */}
      {createOpen && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-primary/40 bg-default-50/70 p-2">
          <div className="flex items-start gap-1.5">
            <Input
              ref={createInputRef}
              aria-label={t<string>("playlist.label.name")}
              className="flex-1"
              errorMessage={createError ?? undefined}
              isInvalid={Boolean(createError)}
              placeholder={t<string>("playlist.label.enterName")}
              size="sm"
              value={createName}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleInlineCreate();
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
            <Button
              className="h-8 shrink-0"
              color="primary"
              isLoading={creating}
              size="sm"
              onPress={() => void handleInlineCreate()}
            >
              {t<string>("playlist.action.create")}
            </Button>
          </div>
        </div>
      )}

      {/* Quick Search when > 5 playlists */}
      {playlists.length > 5 && (
        <Input
          isClearable
          aria-label={t<string>("playlist.label.searchPlaylists")}
          placeholder={t<string>("playlist.label.searchPlaylists")}
          size="sm"
          startContent={<AiOutlineSearch aria-hidden className="text-default-400" />}
          value={query}
          onClear={() => setQuery("")}
          onValueChange={setQuery}
        />
      )}

      <Divider className="my-0" />

      {/* Playlist Rows */}
      <div className="max-h-[340px] overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-default-500">
            <Spinner size="sm" />
            <span>{t<string>("playlist.label.loading")}</span>
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <p className="text-xs text-danger">{loadError}</p>
            <Button size="sm" variant="flat" onPress={() => void loadPlaylists()}>
              {t<string>("common.action.retry")}
            </Button>
          </div>
        ) : filteredPlaylists.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-7 text-center">
            <div className="mb-1 text-sm font-medium text-default-500">
              {t<string>("playlist.label.noPlaylists")}
            </div>
            <div className="text-xs text-default-400">
              {t<string>("playlist.label.createFirstHint")}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {filteredPlaylists.map((pl) => {
              const items = pl.items ?? [];
              const firstItem = items.find((item) => item.resourceId != null);
              const coverResource =
                firstItem?.resourceId != null ? coverResources[firstItem.resourceId] : undefined;
              const isAlreadyAdded =
                addingResourceId != null &&
                items.some((item) => item.resourceId === addingResourceId);
              const isConfirmingDel = confirmingDeleteId === pl.id;
              const isBusy = busyPlaylistId === pl.id;

              return (
                <div
                  key={pl.id}
                  className="group flex items-center gap-2 rounded-lg border border-transparent px-1.5 py-1.5 transition-colors hover:border-default-200/80 hover:bg-default-100/70"
                >
                  <PlaylistItemThumbnail
                    itemType={firstItem?.type ?? PlaylistItemType.Resource}
                    resource={coverResource}
                    size="sm"
                  />

                  <button
                    className="min-w-0 flex-1 text-left"
                    type="button"
                    onClick={() => {
                      if (addingResourceId != null) {
                        void addResourceToPlaylist(pl, addingResourceId);
                      } else {
                        openManager(pl.id);
                      }
                    }}
                  >
                    <div className="truncate text-sm font-medium text-foreground" title={pl.name}>
                      {pl.name}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-default-500">
                      <span>{t<string>("playlist.label.itemCount", { count: items.length })}</span>
                      <span>·</span>
                      <span>{formatIntervalSeconds(pl.interval)}</span>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {addingResourceId != null ? (
                      isAlreadyAdded ? (
                        <Button
                          className="h-7 min-w-0 px-2 text-xs"
                          color="success"
                          isLoading={isBusy}
                          size="sm"
                          startContent={<AiOutlineCheck aria-hidden className="text-xs" />}
                          title={t<string>("playlist.action.addAnother")}
                          variant="flat"
                          onPress={() => void addResourceToPlaylist(pl, addingResourceId)}
                        >
                          {t<string>("playlist.label.alreadyAdded")}
                        </Button>
                      ) : (
                        <Button
                          className="h-7 min-w-0 px-2 text-xs"
                          color="primary"
                          isLoading={isBusy}
                          size="sm"
                          startContent={<AiOutlinePlus aria-hidden className="text-xs" />}
                          variant="flat"
                          onPress={() => void addResourceToPlaylist(pl, addingResourceId)}
                        >
                          {t<string>("playlist.label.addItHere")}
                        </Button>
                      )
                    ) : isConfirmingDel ? (
                      <>
                        <Button
                          className="h-7 min-w-0 px-2 text-xs"
                          color="danger"
                          isLoading={isBusy}
                          size="sm"
                          variant="flat"
                          onPress={() => void handleDelete(pl.id)}
                        >
                          {t<string>("playlist.action.confirmDeleteShort")}
                        </Button>
                        <Button
                          className="h-7 min-w-0 px-1.5 text-xs"
                          size="sm"
                          variant="light"
                          onPress={() => setConfirmingDeleteId(null)}
                        >
                          {t<string>("common.action.cancel")}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Tooltip
                          content={
                            items.length === 0
                              ? t<string>("playlist.label.noPlayableContents")
                              : t<string>("playlist.action.playInBrowser")
                          }
                          delay={300}
                        >
                          <Button
                            isIconOnly
                            aria-label={t<string>("playlist.action.playInBrowser")}
                            className="h-7 w-7 min-w-7"
                            color="success"
                            isDisabled={items.length === 0}
                            size="sm"
                            variant="light"
                            onPress={() => {
                              onRequestClose?.();
                              void playPlaylist(pl);
                            }}
                          >
                            <AiOutlinePlayCircle aria-hidden className="text-lg" />
                          </Button>
                        </Tooltip>

                        {canRunNativeActions && items.length > 0 && (
                          <BatchPlayButton playlistId={pl.id} />
                        )}

                        <Tooltip content={t<string>("playlist.action.edit")} delay={300}>
                          <Button
                            isIconOnly
                            aria-label={t<string>("playlist.action.edit")}
                            className="h-7 w-7 min-w-7 text-default-500"
                            size="sm"
                            variant="light"
                            onPress={() => openManager(pl.id)}
                          >
                            <AiOutlineEdit aria-hidden className="text-base" />
                          </Button>
                        </Tooltip>

                        <Tooltip content={t<string>("playlist.action.delete")} delay={300}>
                          <Button
                            isIconOnly
                            aria-label={t<string>("playlist.action.delete")}
                            className="h-7 w-7 min-w-7"
                            color="danger"
                            size="sm"
                            variant="light"
                            onPress={() => setConfirmingDeleteId(pl.id)}
                          >
                            <AiOutlineDelete aria-hidden className="text-base" />
                          </Button>
                        </Tooltip>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

Collection.displayName = "PlaylistCollection";

export default Collection;
