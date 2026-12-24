"use client";
import type { MediaPlayerEntry, MediaPreviewState } from "../types";
import type { ImageDecodeCache } from "../imageCache";
import type { ImageWheelMode } from "../imagePreferences";
import type { ImageViewState } from "./ImageStage";
import type { MediaType } from "@/sdk/constants";

import React, { forwardRef } from "react";

import MediaRenderer, { type MediaRendererRef } from "./MediaRenderer";
import MediaFooter from "./MediaFooter";
import FilmstripBar from "./FilmstripBar";

import { MediaType as MediaTypeEnum } from "@/sdk/constants";

interface MediaContentProps {
  activeEntry: MediaPlayerEntry;
  activeIndex: number;
  playableEntries: MediaPlayerEntry[];
  mediaType: MediaType;
  playing: boolean;
  currentInitialized: boolean;
  autoPlay?: boolean;
  progress?: number;
  isLightbox?: boolean;
  filmstripVisible?: boolean;
  canLoadThumbnails?: boolean;
  imageCache?: ImageDecodeCache;
  imageWheelMode?: ImageWheelMode;
  onImageViewStateChange?: (state: ImageViewState) => void;
  onUserActivity?: () => void;
  onSelectIndex?: (index: number) => void;
  renderFooterExtra?: (filePath: string) => React.ReactNode;
  renderOperations?: (
    filePath: string,
    mediaType: MediaType,
    playing: boolean,
    reactPlayer: any,
    image: HTMLImageElement | null,
  ) => any;
  onLoad: () => void;
  onVideoReady?: (width: number, height: number) => void;
  onVideoPlay?: () => void;
  onVideoPause?: () => void;
  onVideoEnded?: () => void;
  onVideoSeek?: () => void;
  onVideoStart?: () => void;
  onVideoProgress?: (state: {
    played: number;
    playedSeconds: number;
    loaded: number;
    loadedSeconds: number;
  }) => void;
  onPrevEntry: () => void;
  onNextEntry: () => void;
  onPreviewStateChange?: (path: string, state: MediaPreviewState) => void;
  onOpenAlternative?: (path: string) => void | Promise<void>;
}

const MediaContent = forwardRef<MediaRendererRef, MediaContentProps>((props, ref) => {
  const {
    activeEntry,
    activeIndex,
    playableEntries,
    mediaType,
    playing,
    currentInitialized,
    autoPlay,
    progress,
    isLightbox = false,
    filmstripVisible = false,
    canLoadThumbnails = true,
    imageCache,
    imageWheelMode,
    onImageViewStateChange,
    onUserActivity,
    onSelectIndex,
    renderOperations,
    renderFooterExtra,
    onPrevEntry,
    onNextEntry,
    ...events
  } = props;

  const rendererObj =
    ref && typeof ref !== "function" ? ref.current : null;
  const activePath = activeEntry.playPath || activeEntry.path;
  const footerExtra = renderFooterExtra?.(activePath);
  const showFilmstrip = filmstripVisible && playableEntries.length > 1;

  return (
    <main className={`media-player-main ${isLightbox ? "is-lightbox" : ""}`}>
      <div className="media-player-stage">
        <MediaRenderer
          // Keep the image renderer mounted across image-to-image flips so the double-buffered
          // stage swaps decoded frames cleanly without unmounting or flashing black.
          key={mediaType === MediaTypeEnum.Image ? "image-renderer" : activePath}
          ref={ref}
          canGoNext={activeIndex < playableEntries.length - 1}
          canGoPrevious={activeIndex > 0}
          currentInitialized={currentInitialized}
          entry={activeEntry}
          imageCache={imageCache}
          imageWheelMode={imageWheelMode}
          mediaType={mediaType}
          playing={playing}
          onImageViewStateChange={onImageViewStateChange}
          onNextEntry={onNextEntry}
          onPrevEntry={onPrevEntry}
          onUserActivity={onUserActivity}
          {...events}
        />
      </div>
      {showFilmstrip && onSelectIndex && (
        <FilmstripBar
          activeIndex={activeIndex}
          canLoadThumbnails={canLoadThumbnails}
          entries={playableEntries}
          onSelectIndex={onSelectIndex}
        />
      )}
      {isLightbox ? (
        footerExtra ? <div className="media-player-lightbox-extra">{footerExtra}</div> : null
      ) : (
        <MediaFooter
          activeIndex={activeIndex}
          autoPlay={autoPlay}
          currentInitialized={currentInitialized}
          entry={activeEntry}
          image={rendererObj?.getImageRef() || null}
          mediaType={mediaType}
          playing={playing}
          progress={progress}
          reactPlayer={rendererObj?.getPlayerRef()}
          renderFooterExtra={renderFooterExtra}
          renderOperations={renderOperations}
          totalEntries={playableEntries.length}
          onNextEntry={onNextEntry}
          onPrevEntry={onPrevEntry}
        />
      )}
    </main>
  );
});

MediaContent.displayName = "MediaContent";

export default MediaContent;
