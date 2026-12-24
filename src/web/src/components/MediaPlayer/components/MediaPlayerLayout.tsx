"use client";

import type { BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry } from "@/sdk/Api";
import type { MediaPlayerEntry, MediaPreviewState } from "../types";
import type { ImageDecodeCache } from "../imageCache";
import type { ImageWheelMode } from "../imagePreferences";
import type { ImageViewState } from "./ImageStage";
import type { MediaRendererRef } from "./MediaRenderer";
import type { MediaType } from "@/sdk/constants";

import React, { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import {
  TbArrowsLeftRight,
  TbLayoutBottombar,
  TbLayoutSidebarLeftCollapse,
  TbLayoutSidebarLeftExpand,
  TbMaximize,
  TbMinimize,
  TbPictureInPictureOff,
  TbPictureInPictureOn,
  TbRotate2,
  TbRotateClockwise2,
  TbX,
  TbZoomIn,
  TbZoomOut,
  TbZoomReset,
} from "react-icons/tb";
import { useTranslation } from "react-i18next";

import ThumbnailPanel from "./ThumbnailPanel";
import MediaContent from "./MediaContent";

import { MediaType as MediaTypeEnum } from "@/sdk/constants";

interface MediaPlayerLayoutProps {
  entries: MediaPlayerEntry[];
  playableEntries: MediaPlayerEntry[];
  activeIndex: number;
  activeEntry: MediaPlayerEntry;
  leftPanelCollapsed: boolean;
  playing: boolean;
  currentInitialized: boolean;
  autoPlay?: boolean;
  progress?: number;
  isLightbox?: boolean;
  canTogglePresentation?: boolean;
  onTogglePresentation?: () => void;
  onClose?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  filmstripVisible?: boolean;
  onToggleFilmstrip?: () => void;
  canLoadThumbnails?: boolean;
  imageCache?: ImageDecodeCache;
  imageWheelMode?: ImageWheelMode;
  onToggleImageWheelMode?: () => void;
  imageViewState?: ImageViewState | null;
  onImageViewStateChange?: (state: ImageViewState) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onResetFit?: () => void;
  onZoomActualSize?: () => void;
  onRotateLeft?: () => void;
  onRotateRight?: () => void;
  onSelectIndex?: (index: number) => void;
  scopeControl?: React.ReactNode;
  previewStates?: Record<string, MediaPreviewState>;
  onPreviewStateChange?: (path: string, state: MediaPreviewState) => void;
  onOpenAlternative?: (path: string) => void | Promise<void>;
  renderFooterExtra?: (filePath: string) => React.ReactNode;
  getMediaType: (entry: BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry) => MediaType;
  renderOperations?: (
    filePath: string,
    mediaType: MediaType,
    playing: boolean,
    reactPlayer: any,
    image: HTMLImageElement | null,
  ) => any;
  onEntryClick: (entry: BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry) => void;
  onToggleCollapse: () => void;
  onPrevEntry: () => void;
  onNextEntry: () => void;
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
  onWheel?: (e: React.WheelEvent) => void;
}

const CHROME_IDLE_MS = 2800;

const MediaPlayerLayout = forwardRef<MediaRendererRef, MediaPlayerLayoutProps>(
  (
    {
      entries,
      playableEntries,
      activeIndex,
      activeEntry,
      leftPanelCollapsed,
      playing,
      currentInitialized,
      autoPlay,
      progress,
      isLightbox = false,
      canTogglePresentation = false,
      onTogglePresentation,
      onClose,
      isFullscreen = false,
      onToggleFullscreen,
      filmstripVisible = true,
      onToggleFilmstrip,
      canLoadThumbnails = true,
      imageCache,
      imageWheelMode = "zoom",
      onToggleImageWheelMode,
      imageViewState,
      onImageViewStateChange,
      onZoomIn,
      onZoomOut,
      onResetFit,
      onZoomActualSize,
      onRotateLeft,
      onRotateRight,
      onSelectIndex,
      scopeControl,
      getMediaType,
      renderOperations,
      renderFooterExtra,
      onEntryClick,
      onToggleCollapse,
      onPrevEntry,
      onNextEntry,
      onLoad,
      onVideoReady,
      onVideoPlay,
      onVideoPause,
      onVideoEnded,
      onVideoSeek,
      onVideoStart,
      onVideoProgress,
      onWheel,
      previewStates,
      onPreviewStateChange,
      onOpenAlternative,
    },
    ref,
  ) => {
    const { t } = useTranslation();
    const mediaType = getMediaType(activeEntry);
    const isImage = mediaType === MediaTypeEnum.Image;
    const [chromeVisible, setChromeVisible] = useState(true);
    const chromeHoverRef = useRef(false);
    const idleTimerRef = useRef<ReturnType<typeof setTimeout>>();

    const scheduleIdleHide = useCallback(() => {
      clearTimeout(idleTimerRef.current);
      if (!isLightbox || chromeHoverRef.current || !leftPanelCollapsed) {
        return;
      }
      idleTimerRef.current = setTimeout(() => {
        if (!chromeHoverRef.current) {
          setChromeVisible(false);
        }
      }, CHROME_IDLE_MS);
    }, [isLightbox, leftPanelCollapsed]);

    const wakeChrome = useCallback(() => {
      setChromeVisible(true);
      scheduleIdleHide();
    }, [scheduleIdleHide]);

    useEffect(() => {
      if (!isLightbox || !leftPanelCollapsed) {
        clearTimeout(idleTimerRef.current);
        setChromeVisible(true);

        return;
      }
      scheduleIdleHide();

      return () => clearTimeout(idleTimerRef.current);
    }, [isLightbox, leftPanelCollapsed, scheduleIdleHide]);

    const zoomPercent = imageViewState ? Math.round(imageViewState.scale * 100) : null;
    const showTopBar = isLightbox || isImage;

    return (
      <div
        className={`media-player-shell ${isLightbox ? "is-lightbox" : ""} ${!chromeVisible && isLightbox ? "is-chrome-idle" : ""}`}
        tabIndex={-1}
        onMouseMove={isLightbox ? wakeChrome : undefined}
        onWheel={onWheel}
      >
        {showTopBar && (
          <header
            className={`media-player-topbar ${isLightbox ? "is-lightbox" : "is-window"} ${!chromeVisible && isLightbox ? "is-hidden" : ""}`}
            onMouseEnter={() => {
              chromeHoverRef.current = true;
              clearTimeout(idleTimerRef.current);
              setChromeVisible(true);
            }}
            onMouseLeave={() => {
              chromeHoverRef.current = false;
              scheduleIdleHide();
            }}
          >
            <div className="media-player-topbar-left">
              <button
                aria-label={t(
                  leftPanelCollapsed ? "mediaPlayer.expandFiles" : "mediaPlayer.collapseFiles",
                )}
                className={`media-player-tool-btn ${!leftPanelCollapsed ? "is-active" : ""}`}
                title={t(
                  leftPanelCollapsed ? "mediaPlayer.expandFiles" : "mediaPlayer.collapseFiles",
                )}
                type="button"
                onClick={onToggleCollapse}
              >
                {leftPanelCollapsed ? (
                  <TbLayoutSidebarLeftExpand size={18} />
                ) : (
                  <TbLayoutSidebarLeftCollapse size={18} />
                )}
              </button>
              <span className="media-player-topbar-title" title={activeEntry.path}>
                {activeEntry.name}
              </span>
              {playableEntries.length > 0 && (
                <span className="media-player-topbar-pill media-player-topbar-counter">
                  {activeIndex + 1} / {playableEntries.length}
                </span>
              )}
              {isImage &&
                imageViewState &&
                imageViewState.naturalWidth > 0 &&
                imageViewState.naturalHeight > 0 && (
                  <span className="media-player-topbar-meta">
                    {imageViewState.naturalWidth} × {imageViewState.naturalHeight}
                  </span>
                )}
              {scopeControl}
            </div>

            <div className="media-player-topbar-actions">
              {isImage && (
                <>
                  <button
                    aria-label={t("mediaPlayer.image.zoomOut")}
                    className="media-player-tool-btn"
                    title={`${t("mediaPlayer.image.zoomOut")} (-)`}
                    type="button"
                    onClick={onZoomOut}
                  >
                    <TbZoomOut size={17} />
                  </button>
                  <button
                    aria-label={
                      imageViewState?.isFit
                        ? t("mediaPlayer.image.actualSize")
                        : t("mediaPlayer.image.fitToScreen")
                    }
                    className="media-player-tool-pill"
                    title={
                      imageViewState?.isFit
                        ? `${t("mediaPlayer.image.actualSize")} (1)`
                        : `${t("mediaPlayer.image.fitToScreen")} (0)`
                    }
                    type="button"
                    onClick={() => {
                      if (imageViewState?.isFit) onZoomActualSize?.();
                      else onResetFit?.();
                    }}
                  >
                    {zoomPercent !== null ? `${zoomPercent}%` : t("mediaPlayer.image.fit")}
                  </button>
                  <button
                    aria-label={t("mediaPlayer.image.zoomIn")}
                    className="media-player-tool-btn"
                    title={`${t("mediaPlayer.image.zoomIn")} (+)`}
                    type="button"
                    onClick={onZoomIn}
                  >
                    <TbZoomIn size={17} />
                  </button>
                  {!imageViewState?.isFit && (
                    <button
                      aria-label={t("mediaPlayer.image.fitToScreen")}
                      className="media-player-tool-btn"
                      title={`${t("mediaPlayer.image.fitToScreen")} (0)`}
                      type="button"
                      onClick={onResetFit}
                    >
                      <TbZoomReset size={17} />
                    </button>
                  )}
                  <span className="media-player-topbar-divider" />
                  <button
                    aria-label={t("mediaPlayer.image.rotateLeft")}
                    className="media-player-tool-btn"
                    title={`${t("mediaPlayer.image.rotateLeft")} (Shift+R)`}
                    type="button"
                    onClick={onRotateLeft}
                  >
                    <TbRotate2 size={17} />
                  </button>
                  <button
                    aria-label={t("mediaPlayer.image.rotateRight")}
                    className="media-player-tool-btn"
                    title={`${t("mediaPlayer.image.rotateRight")} (R)`}
                    type="button"
                    onClick={onRotateRight}
                  >
                    <TbRotateClockwise2 size={17} />
                  </button>
                  <span className="media-player-topbar-divider" />
                  <button
                    aria-label={t("mediaPlayer.image.wheelMode.toggle")}
                    aria-pressed={imageWheelMode === "navigate"}
                    className={`media-player-tool-pill ${imageWheelMode === "navigate" ? "is-active" : ""}`}
                    title={t(
                      imageWheelMode === "zoom"
                        ? "mediaPlayer.image.wheelMode.zoomHint"
                        : "mediaPlayer.image.wheelMode.navigateHint",
                    )}
                    type="button"
                    onClick={onToggleImageWheelMode}
                  >
                    {imageWheelMode === "zoom" ? (
                      <>
                        <TbZoomIn size={14} />
                        <span>{t("mediaPlayer.image.wheelMode.zoom")}</span>
                      </>
                    ) : (
                      <>
                        <TbArrowsLeftRight size={14} />
                        <span>{t("mediaPlayer.image.wheelMode.navigate")}</span>
                      </>
                    )}
                  </button>
                </>
              )}

              {playableEntries.length > 1 && onToggleFilmstrip && (
                <button
                  aria-label={t("mediaPlayer.image.toggleFilmstrip")}
                  aria-pressed={filmstripVisible}
                  className={`media-player-tool-btn ${filmstripVisible ? "is-active" : ""}`}
                  title={`${t("mediaPlayer.image.toggleFilmstrip")} (T)`}
                  type="button"
                  onClick={onToggleFilmstrip}
                >
                  <TbLayoutBottombar size={17} />
                </button>
              )}

              {canTogglePresentation && onTogglePresentation && (
                <button
                  aria-label={t(
                    isLightbox
                      ? "mediaPlayer.image.switchToWindow"
                      : "mediaPlayer.image.switchToLightbox",
                  )}
                  className="media-player-tool-btn"
                  title={t(
                    isLightbox
                      ? "mediaPlayer.image.switchToWindow"
                      : "mediaPlayer.image.switchToLightbox",
                  )}
                  type="button"
                  onClick={onTogglePresentation}
                >
                  {isLightbox ? (
                    <TbPictureInPictureOn size={17} />
                  ) : (
                    <TbPictureInPictureOff size={17} />
                  )}
                </button>
              )}

              {onToggleFullscreen && (
                <button
                  aria-label={t(
                    isFullscreen
                      ? "mediaPlayer.image.exitFullscreen"
                      : "mediaPlayer.image.fullscreen",
                  )}
                  className="media-player-tool-btn"
                  title={`${t(isFullscreen ? "mediaPlayer.image.exitFullscreen" : "mediaPlayer.image.fullscreen")} (F)`}
                  type="button"
                  onClick={onToggleFullscreen}
                >
                  {isFullscreen ? <TbMinimize size={17} /> : <TbMaximize size={17} />}
                </button>
              )}

              {isLightbox && onClose && (
                <button
                  aria-label={t("mediaPlayer.window.close")}
                  className="media-player-tool-btn media-player-tool-close"
                  title={`${t("mediaPlayer.window.close")} (Esc)`}
                  type="button"
                  onClick={onClose}
                >
                  <TbX size={19} />
                </button>
              )}
            </div>
          </header>
        )}

        <div className="media-player-body">
          {isLightbox ? (
            !leftPanelCollapsed && (
              <div className="media-player-sidebar-drawer">
                <ThumbnailPanel
                  activeIndex={activeIndex}
                  canLoadThumbnails={canLoadThumbnails}
                  collapsed={false}
                  entries={entries}
                  getMediaType={getMediaType}
                  playableEntries={playableEntries}
                  previewStates={previewStates}
                  onEntryClick={onEntryClick}
                  onToggleCollapse={onToggleCollapse}
                />
              </div>
            )
          ) : (
            <ThumbnailPanel
              activeIndex={activeIndex}
              canLoadThumbnails={canLoadThumbnails}
              collapsed={leftPanelCollapsed}
              entries={entries}
              getMediaType={getMediaType}
              playableEntries={playableEntries}
              previewStates={previewStates}
              onEntryClick={onEntryClick}
              onToggleCollapse={onToggleCollapse}
            />
          )}

          <MediaContent
            ref={ref}
            activeEntry={activeEntry}
            activeIndex={activeIndex}
            autoPlay={autoPlay}
            canLoadThumbnails={canLoadThumbnails}
            currentInitialized={currentInitialized}
            filmstripVisible={filmstripVisible && (isLightbox || isImage)}
            imageCache={imageCache}
            imageWheelMode={imageWheelMode}
            isLightbox={isLightbox}
            mediaType={mediaType}
            playableEntries={playableEntries}
            playing={playing}
            progress={progress}
            renderFooterExtra={renderFooterExtra}
            renderOperations={renderOperations}
            onImageViewStateChange={onImageViewStateChange}
            onLoad={onLoad}
            onNextEntry={onNextEntry}
            onOpenAlternative={onOpenAlternative}
            onPrevEntry={onPrevEntry}
            onPreviewStateChange={onPreviewStateChange}
            onSelectIndex={onSelectIndex}
            onUserActivity={isLightbox ? wakeChrome : undefined}
            onVideoEnded={onVideoEnded}
            onVideoPause={onVideoPause}
            onVideoPlay={onVideoPlay}
            onVideoProgress={onVideoProgress}
            onVideoReady={onVideoReady}
            onVideoSeek={onVideoSeek}
            onVideoStart={onVideoStart}
          />
        </div>
      </div>
    );
  },
);

MediaPlayerLayout.displayName = "MediaPlayerLayout";

export default MediaPlayerLayout;
