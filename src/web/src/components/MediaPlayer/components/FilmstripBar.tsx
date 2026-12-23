"use client";

import type { MediaPlayerEntry } from "../types";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TbFileText, TbMusic, TbPhoto, TbVideo } from "react-icons/tb";
import { useTranslation } from "react-i18next";

import { getEntryMediaType } from "../media";
import { resolveEntryThumbnailUrl } from "../imageCache";

import { MediaType } from "@/sdk/constants";

interface FilmstripBarProps {
  entries: MediaPlayerEntry[];
  activeIndex: number;
  canLoadThumbnails: boolean;
  onSelectIndex: (index: number) => void;
}

const ITEM_WIDTH = 56;
const ITEM_GAP = 6;
const ITEM_STRIDE = ITEM_WIDTH + ITEM_GAP;
const OVERSCAN = 6;

const FilmstripThumb = React.memo(
  ({
    entry,
    index,
    isActive,
    canLoad,
    onSelect,
  }: {
    entry: MediaPlayerEntry;
    index: number;
    isActive: boolean;
    canLoad: boolean;
    onSelect: (index: number) => void;
  }) => {
    const [failed, setFailed] = useState(false);
    const type = getEntryMediaType(entry);
    const thumbUrl = canLoad ? resolveEntryThumbnailUrl(entry, 128) : null;

    useEffect(() => {
      setFailed(false);
    }, [thumbUrl]);

    const renderPlaceholder = () => {
      if (type === MediaType.Video) return <TbVideo size={18} />;
      if (type === MediaType.Audio) return <TbMusic size={18} />;
      if (type === MediaType.Text) return <TbFileText size={18} />;

      return <TbPhoto size={18} />;
    };

    return (
      <button
        aria-current={isActive ? "true" : undefined}
        aria-label={entry.name}
        className={`media-filmstrip-item ${isActive ? "is-active" : ""}`}
        style={{ left: `${index * ITEM_STRIDE}px`, width: `${ITEM_WIDTH}px` }}
        title={`${index + 1}. ${entry.name}`}
        type="button"
        onClick={() => onSelect(index)}
      >
        {thumbUrl && !failed ? (
          <img
            alt=""
            decoding="async"
            draggable={false}
            loading="lazy"
            src={thumbUrl}
            {...({ fetchpriority: "low" } as React.ImgHTMLAttributes<HTMLImageElement>)}
            onError={() => setFailed(true)}
          />
        ) : (
          <span className="media-filmstrip-fallback">
            {renderPlaceholder()}
            {type === MediaType.Image && !thumbUrl && (
              <span className="media-filmstrip-index">{index + 1}</span>
            )}
          </span>
        )}
      </button>
    );
  },
);

FilmstripThumb.displayName = "FilmstripThumb";

const FilmstripBar: React.FC<FilmstripBarProps> = ({
  entries,
  activeIndex,
  canLoadThumbnails,
  onSelectIndex,
}) => {
  const { t } = useTranslation();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(800);
  const [scrollLeft, setScrollLeft] = useState(0);

  const totalWidth = Math.max(0, entries.length * ITEM_STRIDE - ITEM_GAP);

  useLayoutEffect(() => {
    const el = scrollerRef.current;

    if (!el) return;
    const syncWidth = () => {
      setViewportWidth(el.clientWidth || 800);
    };

    syncWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(syncWidth);

    if (typeof observer?.observe !== "function") return;
    observer.observe(el);

    return () => observer.disconnect?.();
  }, []);

  // Center the active thumbnail smoothly whenever activeIndex changes.
  useEffect(() => {
    const el = scrollerRef.current;

    if (!el || entries.length === 0) return;
    const targetCenter = activeIndex * ITEM_STRIDE + ITEM_WIDTH / 2;
    const desiredScroll = Math.max(
      0,
      Math.min(Math.max(0, totalWidth - el.clientWidth), targetCenter - el.clientWidth / 2),
    );

    if (Math.abs(el.scrollLeft - desiredScroll) > ITEM_STRIDE / 2) {
      el.scrollLeft = desiredScroll;
      setScrollLeft(desiredScroll);
    }
  }, [activeIndex, entries.length, totalWidth]);

  // Vertical wheel over the filmstrip scrolls the strip horizontally without zooming the stage.
  useEffect(() => {
    const el = scrollerRef.current;

    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;

      if (!delta) return;
      event.preventDefault();
      event.stopPropagation();
      el.scrollLeft += delta;
    };

    el.addEventListener("wheel", onWheel, { passive: false });

    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  if (entries.length <= 1) {
    return null;
  }

  const startIndex = Math.max(0, Math.floor(scrollLeft / ITEM_STRIDE) - OVERSCAN);
  const endIndex = Math.min(
    entries.length - 1,
    Math.ceil((scrollLeft + viewportWidth) / ITEM_STRIDE) + OVERSCAN,
  );

  const items: React.ReactNode[] = [];

  for (let i = startIndex; i <= endIndex; i++) {
    const item = entries[i];

    if (!item) continue;
    items.push(
      <FilmstripThumb
        key={item.playPath || item.path}
        canLoad={canLoadThumbnails}
        entry={item}
        index={i}
        isActive={i === activeIndex}
        onSelect={onSelectIndex}
      />,
    );
  }

  return (
    <div aria-label={t("mediaPlayer.image.filmstrip")} className="media-filmstrip" role="listbox">
      <div
        ref={scrollerRef}
        className="media-filmstrip-scroller"
        onScroll={(event) => setScrollLeft(event.currentTarget.scrollLeft)}
      >
        <div
          className="media-filmstrip-track"
          style={{
            width: `${totalWidth}px`,
            marginInline: totalWidth < viewportWidth ? "auto" : undefined,
          }}
        >
          {items}
        </div>
      </div>
    </div>
  );
};

export default FilmstripBar;
