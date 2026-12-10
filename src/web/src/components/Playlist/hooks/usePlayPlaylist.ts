"use client";

import type { PlayList } from "../utils";

import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { buildLocalPlaylistMediaEntries, extractErrorMessage } from "../utils";

import { toast } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import MediaPlayer from "@/components/MediaPlayer";
import { MEDIA_PLAYER_WINDOW_PERSISTENCE_KEY } from "@/components/Window/persistence";
import ManagedPlaylistWindow from "@/features/management/ManagedPlaylistWindow";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";

export function usePlayPlaylist() {
  const BApi = useResourceApi();
  const owner = useResourceOwner();
  const { t } = useTranslation();
  const { createWindow } = useBakabaseContext();

  return useCallback(
    async (playlist: PlayList) => {
      const items = playlist.items ?? [];

      if (items.length === 0) {
        toast.danger(t<string>("playlist.label.noPlayableContents"));

        return;
      }

      if (owner && !owner.isLocal) {
        createWindow(
          ManagedPlaylistWindow,
          {
            source: { ...owner },
            items: items.map((item) => ({ ...item })),
            interval: playlist.interval,
          },
          {
            title: `${playlist.name} · ${owner.name}`,
            persistenceKey: MEDIA_PLAYER_WINDOW_PERSISTENCE_KEY,
            persistent: true,
          },
        );

        return;
      }

      try {
        const rsp = await BApi.playlist.getPlaylistFiles(playlist.id);

        if (rsp.code) {
          throw new Error(rsp.message || t<string>("playlist.label.loadFailed"));
        }

        const entries = buildLocalPlaylistMediaEntries(rsp.data ?? []);

        if (entries.length === 0) {
          toast.danger(t<string>("playlist.label.noPlayableContents"));

          return;
        }

        createWindow(
          MediaPlayer,
          {
            entries,
            interval: playlist.interval,
            autoPlay: true,
          },
          {
            title: playlist.name,
            persistenceKey: MEDIA_PLAYER_WINDOW_PERSISTENCE_KEY,
            persistent: true,
          },
        );
      } catch (failure) {
        const message = await extractErrorMessage(failure, t<string>("playlist.label.loadFailed"));

        toast.danger(t<string>("playlist.toast.actionFailed", { message }));
      }
    },
    [BApi, createWindow, owner, t],
  );
}
