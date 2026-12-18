import type { ReactNode } from "react";

import { LuHeart, LuImage, LuStar } from "react-icons/lu";

import { Button, Progress } from "../base";
import { useBakaUI } from "../provider";

import "./media.css";

export interface ResourceCardProps {
  title: string;
  artwork?: ReactNode;
  description?: string;
  /** Rating on a scale of 0 to 5. */
  rating?: number;
  /** Playback position in percent. Omit for unwatched items. */
  progress?: number;
  onOpen: () => void;
  favorite?: boolean;
  onFavoriteChange?: (next: boolean) => void;
}

const copy = {
  cn: { favorite: "收藏", remove: "取消收藏", rating: "评分", progress: "播放进度" },
  en: {
    favorite: "Favorite",
    remove: "Remove from favorites",
    rating: "Rating",
    progress: "Playback progress",
  },
};

export function ResourceCard({
  title,
  artwork,
  description,
  rating,
  progress,
  favorite,
  onFavoriteChange,
  onOpen,
}: ResourceCardProps) {
  const { locale } = useBakaUI();
  const t = copy[locale];

  return (
    <article className="bk-media-card">
      <div className="bk-media-cover">
        {artwork ?? <LuImage aria-hidden size={32} />}
        {rating != null && (
          <span className="bk-media-rating">
            <LuStar aria-hidden fill="currentColor" size={12} />
            <span className="bk-media-sr">{t.rating} </span>
            {rating.toFixed(1)}
          </span>
        )}
        {progress != null && (
          <div className="bk-media-position">
            <Progress aria-label={t.progress} value={progress} />
          </div>
        )}
      </div>
      <div className="bk-media-caption">
        <strong title={title}>{title}</strong>
        {description && <small title={description}>{description}</small>}
      </div>
      {/* Sibling controls give the card and its independent favorite action distinct focus targets. */}
      <Button aria-label={title} className="bk-media-open" intent="ghost" onPress={onOpen}>
        <span className="bk-media-sr">{title}</span>
      </Button>
      {onFavoriteChange && (
        <Button
          iconOnly
          aria-label={`${favorite ? t.remove : t.favorite} · ${title}`}
          className={`bk-media-favorite${favorite ? " is-favorite" : ""}`}
          intent="ghost"
          size="sm"
          onPress={() => onFavoriteChange(!favorite)}
        >
          <LuHeart aria-hidden fill={favorite ? "currentColor" : "none"} size={15} />
        </Button>
      )}
    </article>
  );
}
