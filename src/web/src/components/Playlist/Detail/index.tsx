"use client";

import type { EditablePlaylistItem, PlayList, PlaylistResource } from "../utils";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import SortablePlaylistItemList from "@/components/Playlist/Detail/components/SortablePlaylistItemList";
import {
  PLAYLIST_INTERVAL_PRESETS,
  PLAYLIST_RESOURCE_ADDITIONAL_ITEMS,
  attachItemUids,
  extractErrorMessage,
  normalizeInterval,
  stripItemUids,
} from "@/components/Playlist/utils";
import { Button, Input, NumberInput, Spinner } from "@/components/bakaui";
import { useResourceApi } from "@/features/management/resourceContext";

interface PlaylistDetailProps {
  id: number;
  onChange: (playlist: PlayList) => void;
}

const Detail = ({ id, onChange }: PlaylistDetailProps) => {
  const BApi = useResourceApi();
  const { t } = useTranslation();
  const tRef = useRef(t);

  tRef.current = t;
  const [playlist, setPlaylist] = useState<PlayList | null>(null);
  const [editableItems, setEditableItems] = useState<EditablePlaylistItem[]>([]);
  const [resourceMap, setResourceMap] = useState<Record<number, PlaylistResource>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const loadPlaylistData = async () => {
      try {
        setLoading(true);
        setError(null);
        setResourceMap({});

        const playlistResponse = await BApi.playlist.getPlaylist(id);
        const pl = playlistResponse.data;

        if (!isMounted) return;
        if (!pl) {
          setError(tRef.current<string>("playlist.label.dataEmpty"));

          return;
        }

        setPlaylist(pl);
        setEditableItems(attachItemUids(pl.items));

        const distinctResourceIds = [
          ...new Set(
            (pl.items?.map((item) => item.resourceId) ?? []).filter(
              (resourceId): resourceId is number => resourceId != null,
            ),
          ),
        ];

        if (distinctResourceIds.length > 0) {
          const resourcesResponse = await BApi.resource.getResourcesByKeys({
            ids: distinctResourceIds,
            additionalItems: PLAYLIST_RESOURCE_ADDITIONAL_ITEMS,
          });

          if (!isMounted) return;

          const map = (resourcesResponse.data || []).reduce<Record<number, PlaylistResource>>(
            (acc, resource) => {
              if (resource.id != null) acc[resource.id] = resource;

              return acc;
            },
            {},
          );

          setResourceMap(map);
        }
      } catch (err) {
        if (!isMounted) return;
        const msg = await extractErrorMessage(
          err,
          tRef.current<string>("playlist.label.loadFailed"),
        );

        if (isMounted) setError(msg);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    void loadPlaylistData();

    return () => {
      isMounted = false;
    };
  }, [id, BApi]);

  const emitChange = useCallback(
    (nextPlaylist: PlayList) => {
      setPlaylist(nextPlaylist);
      onChange(nextPlaylist);
    },
    [onChange],
  );

  const handleReorder = useCallback(
    (nextItems: EditablePlaylistItem[]) => {
      if (!playlist) return;
      setEditableItems(nextItems);
      emitChange({ ...playlist, items: stripItemUids(nextItems) });
    },
    [playlist, emitChange],
  );

  const handleRemove = useCallback(
    (uid: string) => {
      if (!playlist) return;
      const nextItems = editableItems.filter((item) => item._uid !== uid);

      setEditableItems(nextItems);
      emitChange({ ...playlist, items: stripItemUids(nextItems) });
    },
    [editableItems, playlist, emitChange],
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-sm text-default-500">
        <Spinner size="sm" />
        <span>{t<string>("playlist.label.loading")}</span>
      </div>
    );
  }

  if (error || !playlist) {
    return (
      <div className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-center text-sm text-danger">
        {error || t<string>("playlist.label.notFound")}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Input
          label={t<string>("playlist.label.name")}
          placeholder={t<string>("playlist.label.enterName")}
          size="sm"
          value={playlist.name || ""}
          onValueChange={(name) => emitChange({ ...playlist, name })}
        />
        <div>
          <NumberInput
            endContent={<span className="text-xs text-default-400">ms</span>}
            label={t<string>("playlist.label.interval")}
            minValue={0}
            size="sm"
            step={500}
            value={normalizeInterval(playlist.interval, 0)}
            onValueChange={(val) =>
              emitChange({ ...playlist, interval: normalizeInterval(val, 0) })
            }
          />
          <div className="mt-1.5 flex items-center gap-1">
            {PLAYLIST_INTERVAL_PRESETS.map((ms) => (
              <Button
                key={ms}
                className="h-5 min-w-0 px-1.5 text-[11px]"
                color={playlist.interval === ms ? "primary" : "default"}
                size="sm"
                variant={playlist.interval === ms ? "flat" : "light"}
                onPress={() => emitChange({ ...playlist, interval: ms })}
              >
                {ms / 1000}s
              </Button>
            ))}
          </div>
        </div>
      </div>
      <div className="overflow-hidden rounded-lg border border-default-200/80">
        {editableItems.length === 0 ? (
          <div className="py-8 text-center text-xs text-default-400">
            {t<string>("playlist.label.emptyItems")}
          </div>
        ) : (
          <SortablePlaylistItemList
            items={editableItems}
            resources={resourceMap}
            onRemove={handleRemove}
            onReorder={handleReorder}
          />
        )}
      </div>
    </div>
  );
};

Detail.displayName = "Detail";

export default Detail;
