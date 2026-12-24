"use client";

import type { MediaPlayerEntry, MediaPreviewState } from "../types";
import type { ImageWheelMode } from "../imagePreferences";

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import ImageStage, { type ImageStageRef, type ImageViewState } from "./ImageStage";
import { ImageDecodeCache, resolveEntryMediaUrl } from "../imageCache";

import { MediaType } from "@/sdk/constants";
import { Spinner } from "@/components/bakaui";
import TextReader from "@/components/TextReader";
import { DesktopPlaybackGuideButton } from "@/components/Resource/components/PlayControl/DesktopPlaybackGuide";
import { trackAnalyticsEvent } from "@/services/Analytics";

export interface MediaRendererRef {
  getImageRef: () => HTMLImageElement | null;
  getPlayerRef: () => HTMLMediaElement | null;
  zoomIn: () => void;
  zoomOut: () => void;
  resetFit: () => void;
  zoomActualSize: () => void;
  rotateLeft: () => void;
  rotateRight: () => void;
}
interface MediaRendererProps {
  entry: MediaPlayerEntry;
  mediaType: MediaType;
  playing: boolean;
  currentInitialized: boolean;
  imageCache?: ImageDecodeCache;
  imageWheelMode?: ImageWheelMode;
  canGoPrevious?: boolean;
  canGoNext?: boolean;
  onPrevEntry?: () => void;
  onNextEntry?: () => void;
  onImageViewStateChange?: (state: ImageViewState) => void;
  onUserActivity?: () => void;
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
  onPlayabilityError?: (error: string) => void;
  onPreviewStateChange?: (path: string, state: MediaPreviewState) => void;
  onOpenAlternative?: (path: string) => void | Promise<void>;
}
export const MEDIA_LOAD_TIMEOUT = 20_000;

/** /file/play already chooses direct play, remux or transcode. The browser judges
 * the delivered bytes; a probe of the original codec must not reject that stream. */
const MediaRenderer = forwardRef<MediaRendererRef, MediaRendererProps>((props, ref) => {
  const {
    entry,
    mediaType,
    playing,
    imageCache,
    imageWheelMode = "zoom",
    canGoPrevious = false,
    canGoNext = false,
    onPrevEntry,
    onNextEntry,
    onImageViewStateChange,
    onUserActivity,
    onLoad,
    onVideoReady,
    onVideoPlay,
    onVideoPause,
    onVideoEnded,
    onVideoSeek,
    onVideoStart,
    onVideoProgress,
    onPlayabilityError,
    onPreviewStateChange,
    onOpenAlternative,
  } = props;
  const { t } = useTranslation();
  const imageStageRef = useRef<ImageStageRef>(null);
  const fallbackCacheRef = useRef<ImageDecodeCache | null>(null);

  if (!imageCache && !fallbackCacheRef.current) {
    fallbackCacheRef.current = new ImageDecodeCache(12, 1);
  }
  const activeCache = imageCache ?? fallbackCacheRef.current!;

  useEffect(
    () => () => {
      fallbackCacheRef.current?.clear();
      fallbackCacheRef.current = null;
    },
    [],
  );

  const media = useRef<HTMLVideoElement | HTMLAudioElement>(null);
  const analyticsStarted = useRef(false);
  const analyticsRead = useRef(false);
  const [status, setStatus] = useState<"loading" | "ready" | "buffering" | "error">("loading");
  const [errorKey, setErrorKey] = useState("mediaPlayer.media.failed");
  const [attempt, setAttempt] = useState(0);
  const [mediaMetadataReceived, setMediaMetadataReceived] = useState(false);
  const [openingAlternative, setOpeningAlternative] = useState(false);
  const [alternativeFailed, setAlternativeFailed] = useState(false);
  const path = entry.playPath || entry.path;
  const isMedia = mediaType === MediaType.Video || mediaType === MediaType.Audio;
  const needsLoad = isMedia || mediaType === MediaType.Image;
  const supportsPreview = needsLoad || mediaType === MediaType.Text;
  const source = resolveEntryMediaUrl(entry);

  useImperativeHandle(ref, () => ({
    getImageRef: () => imageStageRef.current?.getImageElement() ?? null,
    getPlayerRef: () => media.current,
    zoomIn: () => imageStageRef.current?.zoomIn(),
    zoomOut: () => imageStageRef.current?.zoomOut(),
    resetFit: () => imageStageRef.current?.resetFit(),
    zoomActualSize: () => imageStageRef.current?.zoomActualSize(),
    rotateLeft: () => imageStageRef.current?.rotateLeft(),
    rotateRight: () => imageStageRef.current?.rotateRight(),
  }));

  useEffect(() => {
    analyticsStarted.current = false;
    if (mediaType === MediaType.Image && attempt === 0 && activeCache.getReady(source)) {
      setStatus("ready");
    } else {
      setStatus("loading");
    }
    setAlternativeFailed(false);
    setMediaMetadataReceived(false);
  }, [path, source, mediaType, attempt, activeCache]);
  useEffect(() => {
    onPreviewStateChange?.(
      path,
      !supportsPreview
        ? "unavailable"
        : status === "error"
          ? "failed"
          : status === "ready"
            ? "ready"
            : "loading",
    );
  }, [path, supportsPreview, status, onPreviewStateChange]);
  useEffect(() => {
    if (!needsLoad || (status !== "loading" && status !== "buffering")) return;
    const timer = setTimeout(() => {
      setErrorKey("mediaPlayer.media.timeout");
      setStatus("error");
      onPlayabilityError?.(t("mediaPlayer.media.timeout"));
    }, MEDIA_LOAD_TIMEOUT);

    return () => clearTimeout(timer);
  }, [path, mediaType, attempt, status, needsLoad, t]);

  useEffect(() => {
    const element = media.current;

    if (!element || !isMedia || status === "error") return;
    let cancelled = false;

    if (playing && element.paused) {
      void element.play()?.catch((error: DOMException) => {
        if (cancelled || media.current !== element) return;
        // Autoplay rejection leaves native controls available for a user gesture.
        if (error.name === "NotAllowedError" || error.name === "AbortError") onVideoPause?.();
        else {
          setErrorKey("mediaPlayer.media.unsupported");
          setStatus("error");
          onPlayabilityError?.(t("mediaPlayer.media.unsupported"));
        }
      });
    } else if (!playing && !element.paused) element.pause();

    return () => {
      cancelled = true;
    };
  }, [playing, isMedia, status, path]);

  const ready = useCallback(() => {
    if (!analyticsRead.current && (mediaType === MediaType.Image || mediaType === MediaType.Text)) {
      analyticsRead.current = true;
      trackAnalyticsEvent("reader_opened", {
        media_kind: mediaType === MediaType.Image ? "image" : "text",
      });
    }
    setStatus("ready");
    if (isMedia) setMediaMetadataReceived(true);
    onLoad();
    const element = media.current;

    if (element instanceof HTMLVideoElement)
      onVideoReady?.(element.videoWidth, element.videoHeight);
  }, [mediaType, isMedia, onLoad, onVideoReady]);
  const failed = useCallback(() => {
    const code = media.current?.error?.code;
    const key =
      code === 2
        ? "mediaPlayer.media.network"
        : code === 3
          ? "mediaPlayer.media.decode"
          : code === 4
            ? "mediaPlayer.media.unsupported"
            : "mediaPlayer.media.failed";

    setErrorKey(key);
    setStatus("error");
    onPlayabilityError?.(t(key));
  }, [onPlayabilityError, t]);
  const handleImageLoadStart = useCallback(() => {
    setStatus("loading");
  }, []);
  const handleImageLoadSuccess = useCallback(() => {
    ready();
  }, [ready]);
  const noop = useCallback(() => {}, []);
  const events = {
    onLoadedMetadata: ready,
    onCanPlay: ready,
    onError: failed,
    onWaiting: () => {
      if (!media.current?.paused || media.current.readyState < 1) setStatus("buffering");
    },
    onStalled: () => {
      if (!media.current?.paused || media.current.readyState < 1) setStatus("buffering");
    },
    onPlaying: () => {
      if (!analyticsStarted.current) {
        analyticsStarted.current = true;
        trackAnalyticsEvent("playback_started", {
          playback_mode: "browser",
          media_kind: mediaType === MediaType.Audio ? "audio" : "video",
        });
      }
      setStatus("ready");
      onVideoStart?.();
    },
    onPlay: () => onVideoPlay?.(),
    onPause: () => onVideoPause?.(),
    onEnded: () => onVideoEnded?.(),
    onSeeked: () => onVideoSeek?.(),
    onTimeUpdate: () => {
      const element = media.current;

      if (!element) return;
      const duration = Number.isFinite(element.duration) ? element.duration : 0;
      const loaded = element.buffered.length
        ? element.buffered.end(element.buffered.length - 1)
        : 0;

      onVideoProgress?.({
        played: duration ? element.currentTime / duration : 0,
        playedSeconds: element.currentTime,
        loaded: duration ? loaded / duration : 0,
        loadedSeconds: loaded,
      });
    },
  };

  const alternative = onOpenAlternative && (
    <div className="media-player-alternative">
      <button
        className="media-player-button"
        disabled={openingAlternative}
        onClick={async () => {
          setOpeningAlternative(true);
          setAlternativeFailed(false);
          try {
            await onOpenAlternative(path);
          } catch {
            setAlternativeFailed(true);
          } finally {
            setOpeningAlternative(false);
          }
        }}
      >
        {t("mediaPlayer.preview.chooseAlternative")}
      </button>
      {alternativeFailed && (
        <p className="media-player-hint" role="alert">
          {t("mediaPlayer.preview.alternativeFailed")}
        </p>
      )}
    </div>
  );

  if (mediaType === MediaType.Text)
    return (
      <div className="media-player-text-preview">
        <TextReader
          key={source}
          file={path}
          sourceUrl={entry.mediaUrl}
          onError={(error) => {
            setStatus("error");
            onPlayabilityError?.(error);
          }}
          onLoad={ready}
        />
        {status === "error" && alternative}
      </div>
    );
  if (!needsLoad)
    return (
      <div className="media-player-empty">
        <span className="media-player-state-icon">◇</span>
        <strong>{t("mediaPlayer.unsupported")}</strong>
        <span className="media-player-hint">{t("mediaPlayer.unsupportedDescription")}</span>
        <code>{entry.ext || entry.name}</code>
        {alternative}
        <DesktopPlaybackGuideButton />
      </div>
    );
  if (status === "error")
    return (
      <div className="media-player-empty" role="alert">
        <span className="media-player-state-icon">!</span>
        <strong>{t(errorKey)}</strong>
        <p className="media-player-hint">
          {t(isMedia ? "mediaPlayer.media.failureHint" : "mediaPlayer.image.failureHint")}
        </p>
        <button
          className="media-player-button"
          onClick={() => {
            setStatus("loading");
            setAttempt((value) => value + 1);
          }}
        >
          {t("mediaPlayer.retry")}
        </button>
        {alternative}
        {/* Code 4 can also mean an initial HTTP 403/404/500. Only suggest player
            compatibility after this attempt delivered actual media metadata. */}
        {mediaMetadataReceived && errorKey === "mediaPlayer.media.decode" && (
          <DesktopPlaybackGuideButton />
        )}
      </div>
    );

  /* eslint-disable jsx-a11y/media-has-caption -- User-selected local media has no supplied caption track. Subtitle files remain available as separate text previews; do not attach a fictitious caption URL. */
  return (
    <div className="media-renderer">
      {mediaType === MediaType.Image ? (
        <ImageStage
          ref={imageStageRef}
          attempt={attempt}
          cache={activeCache}
          canGoNext={canGoNext}
          canGoPrevious={canGoPrevious}
          entry={entry}
          sourceUrl={source}
          wheelMode={imageWheelMode}
          onLoadError={failed}
          onLoadStart={handleImageLoadStart}
          onLoadSuccess={handleImageLoadSuccess}
          onNextEntry={onNextEntry ?? noop}
          onPrevEntry={onPrevEntry ?? noop}
          onUserActivity={onUserActivity}
          onViewStateChange={onImageViewStateChange}
        />
      ) : mediaType === MediaType.Video ? (
        <video
          key={`${path}:${attempt}`}
          ref={media as React.RefObject<HTMLVideoElement>}
          controls
          playsInline
          preload="metadata"
          src={source}
          {...events}
          aria-label={entry.name}
        />
      ) : (
        <div className="media-player-audio">
          <span className="media-player-audio-symbol">♫</span>
          <h2>{entry.name}</h2>
          <audio
            key={`${path}:${attempt}`}
            ref={media as React.RefObject<HTMLAudioElement>}
            controls
            preload="metadata"
            src={source}
            {...events}
            aria-label={entry.name}
          />
        </div>
      )}
      {mediaType !== MediaType.Image && (status === "loading" || status === "buffering") && (
        <div className="media-player-loading" role="status">
          <Spinner size="lg" />
          <span>
            {t(status === "buffering" ? "mediaPlayer.buffering" : "mediaPlayer.loadingMedia")}
          </span>
        </div>
      )}
    </div>
  );
  /* eslint-enable jsx-a11y/media-has-caption */
});

MediaRenderer.displayName = "MediaRenderer";
export default MediaRenderer;
