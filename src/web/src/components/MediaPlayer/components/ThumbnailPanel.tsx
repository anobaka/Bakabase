"use client";
import type { ListRowProps } from "react-virtualized";
import type { BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry } from "@/sdk/Api";
import type { MediaPlayerEntry, MediaPreviewState } from "../types";

import React, { useCallback, useMemo, useRef, useState } from "react";
import { TbLayoutSidebarLeftCollapse, TbLayoutSidebarLeftExpand, TbSearch } from "react-icons/tb";
import { AutoSizer, List } from "react-virtualized";
import { useTranslation } from "react-i18next";

import ThumbnailPanelItem from "./ThumbnailPanelItem";
import { resolveEntryThumbnailUrl } from "../imageCache";

import { MediaType } from "@/sdk/constants";

interface ThumbnailPanelProps {
  entries: MediaPlayerEntry[];
  playableEntries: MediaPlayerEntry[];
  activeIndex: number;
  collapsed: boolean;
  canLoadThumbnails?: boolean;
  onToggleCollapse: () => void;
  onEntryClick: (entry: BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry) => void;
  getMediaType: (entry: BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry) => MediaType;
  previewStates?: Record<string, MediaPreviewState>;
}
const ThumbnailPanel = React.memo(
  ({
    entries,
    playableEntries,
    activeIndex,
    collapsed,
    canLoadThumbnails = true,
    onToggleCollapse,
    onEntryClick,
    getMediaType,
    previewStates,
  }: ThumbnailPanelProps) => {
    const { t } = useTranslation();
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState<MediaType | undefined>();
    const list = useRef<List>(null);
    const activePath = playableEntries[activeIndex]?.path;
    const normalizedSearch = search.trim().toLocaleLowerCase();
    const visible = useMemo(
      () =>
        entries.filter(
          (entry) =>
            (filter === undefined || getMediaType(entry) === filter) &&
            (!normalizedSearch ||
              (entry.name || entry.path).toLocaleLowerCase().includes(normalizedSearch)),
        ),
      [entries, filter, normalizedSearch, getMediaType],
    );
    const activeVisibleIndex = useMemo(
      () => visible.findIndex((entry) => entry.path === activePath),
      [visible, activePath],
    );
    const types = useMemo(
      () =>
        [MediaType.Video, MediaType.Audio, MediaType.Image, MediaType.Text].filter((type) =>
          entries.some((entry) => getMediaType(entry) === type),
        ),
      [entries, getMediaType],
    );
    const getThumbnailUrl = useCallback(
      (entry: MediaPlayerEntry) =>
        canLoadThumbnails ? resolveEntryThumbnailUrl(entry, 96) : null,
      [canLoadThumbnails],
    );
    const renderRow = useCallback(
      ({ index, key, style }: ListRowProps) => {
        const entry = visible[index];

        return (
          <div key={key} style={style}>
            <ThumbnailPanelItem
              activeIndex={activeIndex}
              activeThumbnailRef={null}
              entry={entry}
              getMediaType={getMediaType}
              getThumbnailUrl={getThumbnailUrl}
              index={index}
              isActive={entry.path === activePath}
              previewState={previewStates?.[entry.playPath || entry.path]}
              onEntryClick={onEntryClick}
            />
          </div>
        );
      },
      [visible, activeIndex, getMediaType, getThumbnailUrl, activePath, previewStates, onEntryClick],
    );

    return (
      <aside
        aria-label={t("mediaPlayer.files")}
        className={`media-player-sidebar ${collapsed ? "is-collapsed" : ""}`}
      >
        <div className="media-player-sidebar-heading">
          {!collapsed && (
            <strong>
              {t("mediaPlayer.files")} <small>{entries.length}</small>
            </strong>
          )}
          <button
            aria-label={t(collapsed ? "mediaPlayer.expandFiles" : "mediaPlayer.collapseFiles")}
            className="media-player-icon-button"
            title={t(collapsed ? "mediaPlayer.expandFiles" : "mediaPlayer.collapseFiles")}
            type="button"
            onClick={onToggleCollapse}
          >
            {collapsed ? (
              <TbLayoutSidebarLeftExpand size={20} />
            ) : (
              <TbLayoutSidebarLeftCollapse size={20} />
            )}
          </button>
        </div>
        {!collapsed && (
          <>
            <label className="media-player-search">
              <TbSearch size={16} />
              <input
                aria-label={t("mediaPlayer.searchFiles")}
                placeholder={t("mediaPlayer.searchFiles")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            {types.length > 1 && (
              <div className="media-player-filters">
                <button
                  className={filter === undefined ? "is-active" : ""}
                  type="button"
                  onClick={() => setFilter(undefined)}
                >
                  {t("mediaPlayer.type.all")}
                </button>
                {types.map((type) => (
                  <button
                    key={type}
                    className={filter === type ? "is-active" : ""}
                    type="button"
                    onClick={() => setFilter(type)}
                  >
                    {t(
                      `mediaPlayer.type.${type === MediaType.Video ? "video" : type === MediaType.Audio ? "audio" : type === MediaType.Image ? "image" : "text"}`,
                    )}
                  </button>
                ))}
              </div>
            )}
            <div
              aria-label={t("mediaPlayer.files")}
              className="media-player-file-list"
              role="listbox"
            >
              {visible.length ? (
                <AutoSizer>
                  {({ height, width }) => (
                    <List
                      ref={list}
                      height={height}
                      overscanRowCount={4}
                      rowCount={visible.length}
                      rowHeight={72}
                      rowRenderer={renderRow}
                      scrollToIndex={activeVisibleIndex >= 0 ? activeVisibleIndex : undefined}
                      width={width}
                    />
                  )}
                </AutoSizer>
              ) : (
                <div className="media-player-empty media-player-list-empty">
                  {t("mediaPlayer.noMatchingFiles")}
                </div>
              )}
            </div>
          </>
        )}
      </aside>
    );
  },
);

ThumbnailPanel.displayName = "ThumbnailPanel";

export default ThumbnailPanel;
