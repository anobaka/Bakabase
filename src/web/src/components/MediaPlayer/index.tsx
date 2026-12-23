"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import "./index.scss";
import MediaPlayerLayout from "./components/MediaPlayerLayout";
import type { MediaRendererRef } from "./components/MediaRenderer";
import type { ImageViewState } from "./components/ImageStage";
import { ImageDecodeCache } from "./imageCache";
import {
  readFilmstripVisible,
  readImageWheelMode,
  writeFilmstripVisible,
  writeImageWheelMode,
  type ImageWheelMode,
} from "./imagePreferences";
import {
  COMPRESSED_FILE_ROOT_SEPARATOR,
  type MediaPlayerEntry,
  type MediaPlayerProps,
  type MediaPlayerRef,
  type MediaBrowseScope,
  type MediaPreviewState,
} from "./types";
import { getEntryMediaType, isPreviewEntry, mediaPathKey, selectInitialMediaIndex } from "./media";
import { usePlayerInput } from "./usePlayerInput";

import { useWindowHost } from "@/components/Window/WindowHostContext";
import { DataOrigin, IwFsType, MediaType } from "@/sdk/constants";
import { Spinner } from "@/components/bakaui";
import BApi from "@/sdk/BApi";

export type { MediaPlayerEntry, MediaPlayerProps, MediaPlayerRef };

const toExpandedEntry = (path: string): MediaPlayerEntry => {
  const name = path.split(/[/\\]/).pop() || path;
  const ext = name.includes(".") ? name.split(".").pop() : undefined;

  return {
    path,
    playPath: path,
    name,
    meaningfulName: name,
    ext,
    type: IwFsType.Unknown,
    passwordsForDecompressing: [],
  };
};

const MediaPlayer = forwardRef<MediaPlayerRef, MediaPlayerProps>(
  (
    {
      defaultActiveIndex,
      entries: propEntries,
      interval = 3000,
      renderOperations,
      renderFooterExtra,
      autoPlay = false,
      resourceScope = false,
      initialScope = "resource",
      configuredPaths: propConfiguredPaths,
      expandDirectoryPath,
      expandConfiguredResourceId,
      initialSelectedPath,
      autoLightboxForImage = false,
      onOpenAlternative,
      canOpenAlternative,
      ...otherProps
    },
    ref,
  ) => {
    const { t } = useTranslation();
    const host = useWindowHost();
    const isLightbox = host?.presentation === "lightbox";
    const root = useRef<HTMLDivElement>(null);
    const rendererRef = useRef<MediaRendererRef>(null);
    const imageCacheRef = useRef<ImageDecodeCache | null>(null);

    if (!imageCacheRef.current) {
      imageCacheRef.current = new ImageDecodeCache(24, 2);
    }

    useEffect(
      () => () => {
        imageCacheRef.current?.clear();
        imageCacheRef.current = null;
      },
      [],
    );

    const [entries, setEntries] = useState<MediaPlayerEntry[]>(() =>
      propEntries.map((entry) => ({ ...entry, playPath: entry.playPath || entry.path })),
    );
    const [configuredPaths, setConfiguredPaths] = useState<string[] | undefined>(
      propConfiguredPaths,
    );

    useEffect(() => {
      setConfiguredPaths(propConfiguredPaths);
    }, [propConfiguredPaths]);

    const initialPlayable = useMemo(() => {
      const candidates = new Set((propConfiguredPaths ?? []).map(mediaPathKey));
      const base = propEntries.map((entry) => ({
        ...entry,
        playPath: entry.playPath || entry.path,
      }));
      const filtered =
        resourceScope && initialScope === "configured"
          ? base.filter((entry) => candidates.has(mediaPathKey(entry.path)))
          : base;

      return filtered.filter(isPreviewEntry);
    }, []);

    const [activeIndex, setActiveIndex] = useState(() => {
      if (initialSelectedPath) {
        return selectInitialMediaIndex(initialPlayable, [initialSelectedPath]);
      }
      if (defaultActiveIndex !== undefined && propEntries[defaultActiveIndex]) {
        return selectInitialMediaIndex(initialPlayable, [propEntries[defaultActiveIndex].path]);
      }

      return selectInitialMediaIndex(initialPlayable);
    });

    const initialFirstEntry = initialPlayable[activeIndex];
    const startsWithImage =
      initialFirstEntry !== undefined && getEntryMediaType(initialFirstEntry) === MediaType.Image;

    const [loading, setLoading] = useState(
      () => propEntries.length === 0 && Boolean(expandDirectoryPath),
    );
    const [error, setError] = useState(false);
    const [loadAttempt, setLoadAttempt] = useState(0);
    // Start sidebar collapsed in lightbox or image-first views so thumbnails never compete with the hero image.
    const [collapsed, setCollapsed] = useState(() => isLightbox || startsWithImage);
    const [playing, setPlaying] = useState(autoPlay);
    const [initialized, setInitialized] = useState(false);
    const [heroReadyForThumbs, setHeroReadyForThumbs] = useState(() => !startsWithImage);
    const [scope, setScope] = useState<MediaBrowseScope>(initialScope);
    const [previewStates, setPreviewStates] = useState<Record<string, MediaPreviewState>>({});
    const [imageWheelMode, setImageWheelMode] = useState<ImageWheelMode>(readImageWheelMode);
    const [filmstripVisible, setFilmstripVisible] = useState<boolean>(readFilmstripVisible);
    const [imageViewState, setImageViewState] = useState<ImageViewState | null>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout>>();
    const directionRef = useRef<1 | -1>(1);
    const activePathRef = useRef<string | undefined>(initialFirstEntry?.path);
    const autoUpgradedLightboxRef = useRef(false);

    const scopedEntries = useMemo(() => {
      if (!resourceScope || scope !== "configured") return entries;
      const candidates = new Set((configuredPaths ?? []).map(mediaPathKey));

      return entries.filter((entry) => candidates.has(mediaPathKey(entry.path)));
    }, [entries, resourceScope, scope, configuredPaths]);
    const playableEntries = useMemo(() => scopedEntries.filter(isPreviewEntry), [scopedEntries]);
    const activeEntry = playableEntries[activeIndex];

    activePathRef.current = activeEntry?.path;

    // Fallback so filmstrip/sidebar thumbnails still load even if the initial hero image fails or is slow.
    useEffect(() => {
      if (heroReadyForThumbs) return;
      const fallback = setTimeout(() => setHeroReadyForThumbs(true), 400);

      return () => clearTimeout(fallback);
    }, [heroReadyForThumbs]);

    useEffect(() => {
      const onFsChange = () => {
        setIsFullscreen(Boolean(document.fullscreenElement));
      };

      document.addEventListener("fullscreenchange", onFsChange);

      return () => document.removeEventListener("fullscreenchange", onFsChange);
    }, []);

    useEffect(() => {
      root.current?.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
      let cancelled = false;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      const initialize = async () => {
        let next: MediaPlayerEntry[] = propEntries.map((entry) => ({
          ...entry,
          playPath: entry.playPath || entry.path,
        }));
        let nextConfigured = propConfiguredPaths;
        const single = propEntries.length === 1 ? propEntries[0] : undefined;
        const needsBackgroundDir = Boolean(expandDirectoryPath);
        const needsSingleExpansion =
          !needsBackgroundDir &&
          Boolean(
            single && [IwFsType.Directory, IwFsType.CompressedFileEntry].includes(single.type),
          );

        setError(false);

        if (needsBackgroundDir && expandDirectoryPath) {
          if (next.length === 0) setLoading(true);
          try {
            const allFilesPromise = BApi.file.getAllFiles(
              { path: expandDirectoryPath },
              { signal: controller.signal },
            );
            const playablePromise =
              propConfiguredPaths === undefined && expandConfiguredResourceId
                ? BApi.resource
                    .getResourcePlayableItems(expandConfiguredResourceId, {
                      signal: controller.signal,
                    })
                    .catch(() => null)
                : Promise.resolve(null);

            const [filesRsp, locatedRsp] = await Promise.all([allFilesPromise, playablePromise]);

            if (cancelled) return;
            if (locatedRsp && !locatedRsp.code && locatedRsp.data) {
              nextConfigured = locatedRsp.data
                .filter((item) => item.origin === DataOrigin.FileSystem)
                .map((item) => item.key)
                .filter((p): p is string => !!p);
              setConfiguredPaths(nextConfigured);
            }

            if (!filesRsp.code && filesRsp.data && filesRsp.data.length > 0) {
              next = filesRsp.data.flatMap((path) => (path ? [toExpandedEntry(path)] : []));
            } else if (next.length === 0) {
              if (filesRsp.code || !filesRsp.data) setError(true);
            }
          } catch {
            if (!cancelled && next.length === 0) setError(true);
          }
        } else if (needsSingleExpansion && single) {
          setLoading(true);
          try {
            if (single.type === IwFsType.Directory) {
              const rsp = await BApi.file.getAllFiles(
                { path: single.path },
                { signal: controller.signal },
              );

              if (rsp.code || !rsp.data) throw new Error();
              next = rsp.data.map(toExpandedEntry);
            } else {
              const rsp = await BApi.file.getCompressedFileEntries(
                { compressedFilePath: single.path },
                { signal: controller.signal },
              );

              if (rsp.code || !rsp.data) throw new Error();
              next = rsp.data.map((entry) => {
                const entryName = entry.path?.split(/[/\\]/).pop() || "";

                return {
                  path: entry.path || "",
                  playPath: `${single.path}${COMPRESSED_FILE_ROOT_SEPARATOR}${entry.path}`,
                  name: entryName,
                  meaningfulName: entryName,
                  type: IwFsType.Unknown,
                  passwordsForDecompressing: [],
                };
              });
            }
          } catch {
            if (!cancelled) setError(true);
          }
        }

        if (cancelled) return;
        clearTimeout(timeout);

        // Skip redundant state churn when nothing expanded beyond the initial propEntries.
        if (needsBackgroundDir || needsSingleExpansion || loadAttempt > 0) {
          setEntries(next);
          const configured = new Set((nextConfigured ?? []).map(mediaPathKey));
          const files = next.filter(
            (entry) =>
              isPreviewEntry(entry) &&
              (!resourceScope || scope !== "configured" || configured.has(mediaPathKey(entry.path))),
          );

          const preservePaths = activePathRef.current
            ? [activePathRef.current]
            : initialSelectedPath
              ? [initialSelectedPath]
              : nextConfigured ?? [];
          const nextIndex =
            defaultActiveIndex === undefined || needsBackgroundDir
              ? selectInitialMediaIndex(files, preservePaths)
              : selectInitialMediaIndex(
                  files,
                  next[defaultActiveIndex] ? [next[defaultActiveIndex].path] : preservePaths,
                );

          setActiveIndex(nextIndex);

          const firstEntry = files[nextIndex];

          if (
            firstEntry &&
            autoLightboxForImage &&
            !autoUpgradedLightboxRef.current &&
            getEntryMediaType(firstEntry) === MediaType.Image
          ) {
            autoUpgradedLightboxRef.current = true;
            setCollapsed(true);
            host?.setPresentation("lightbox");
          }
        }
        setLoading(false);
      };

      void initialize();

      return () => {
        cancelled = true;
        clearTimeout(timeout);
        controller.abort();
      };
    }, [
      propEntries,
      defaultActiveIndex,
      loadAttempt,
      expandDirectoryPath,
      expandConfiguredResourceId,
      initialSelectedPath,
    ]);

    const changeScope = (value: MediaBrowseScope) => {
      setScope(value);
      // Scope changes are local filtering; they do not start another discovery or lose load results.
      setActiveIndex(0);
    };

    const previewChanged = useCallback((path: string, state: MediaPreviewState) => {
      setPreviewStates((current) =>
        current[path] === state ? current : { ...current, [path]: state },
      );
    }, []);

    const previous = useCallback(() => {
      directionRef.current = -1;
      setActiveIndex((index) => Math.max(0, index - 1));
    }, []);
    const next = useCallback(() => {
      directionRef.current = 1;
      setActiveIndex((index) => Math.max(0, Math.min(playableEntries.length - 1, index + 1)));
    }, [playableEntries.length]);
    const goFirst = useCallback(() => {
      directionRef.current = -1;
      setActiveIndex(0);
    }, []);
    const goLast = useCallback(() => {
      directionRef.current = 1;
      setActiveIndex(Math.max(0, playableEntries.length - 1));
    }, [playableEntries.length]);

    const toggleImageWheelMode = useCallback(() => {
      setImageWheelMode((prev) => {
        const updated = prev === "zoom" ? "navigate" : "zoom";

        writeImageWheelMode(updated);

        return updated;
      });
    }, []);

    const toggleFilmstrip = useCallback(() => {
      setFilmstripVisible((prev) => {
        const updated = !prev;

        writeFilmstripVisible(updated);

        return updated;
      });
    }, []);

    const toggleFullscreen = useCallback(() => {
      const target = root.current?.closest<HTMLElement>("[data-bakabase-window-id]") ?? root.current;

      if (!target) return;
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      } else {
        void target.requestFullscreen?.().catch(() => {});
      }
    }, []);

    const togglePresentation = useCallback(() => {
      if (!host) return;
      const nextMode = host.presentation === "lightbox" ? "window" : "lightbox";

      host.setPresentation(nextMode);
      if (nextMode === "lightbox") {
        setCollapsed(true);
      }
    }, [host]);

    const selectIndex = useCallback(
      (index: number) => {
        if (index < 0 || index >= playableEntries.length) return;
        directionRef.current = index >= activeIndex ? 1 : -1;
        setActiveIndex(index);
      },
      [activeIndex, playableEntries.length],
    );

    const handleEntryClick = useCallback(
      (entry: { path: string }) => {
        const index = playableEntries.findIndex((item) => item.path === entry.path);

        if (index >= 0) selectIndex(index);
      },
      [playableEntries, selectIndex],
    );

    usePlayerInput(root, {
      mediaType: activeEntry ? getEntryMediaType(activeEntry) : undefined,
      imageWheelMode,
      canGoPrevious: activeIndex > 0,
      canGoNext: activeIndex < playableEntries.length - 1,
      previous,
      next,
      goFirst,
      goLast,
      togglePlaying: () => setPlaying((value) => !value),
      zoomIn: () => rendererRef.current?.zoomIn(),
      zoomOut: () => rendererRef.current?.zoomOut(),
      resetFit: () => rendererRef.current?.resetFit(),
      zoomActualSize: () => rendererRef.current?.zoomActualSize(),
      rotateLeft: () => rendererRef.current?.rotateLeft(),
      rotateRight: () => rendererRef.current?.rotateRight(),
      toggleFilmstrip,
      toggleFullscreen,
    });
    useImperativeHandle(ref, () => ({ gotoPrevEntry: previous, gotoNextEntry: next }), [
      previous,
      next,
    ]);

    useEffect(() => {
      setPlaying(autoPlay);
      setInitialized(false);
      clearTimeout(timer.current);

      return () => clearTimeout(timer.current);
    }, [activeEntry?.playPath, autoPlay]);

    const loaded = useCallback(() => {
      setInitialized(true);
      setHeroReadyForThumbs(true);
      if (activeEntry && getEntryMediaType(activeEntry) === MediaType.Image) {
        imageCacheRef.current?.prefetchAround(playableEntries, activeIndex, directionRef.current);
      }
      if (
        autoPlay &&
        activeEntry &&
        [MediaType.Image, MediaType.Text].includes(getEntryMediaType(activeEntry))
      )
        timer.current = setTimeout(next, Math.max(interval, 1000));
    }, [activeEntry, playableEntries, activeIndex, autoPlay, interval, next]);

    // When full directory entries finish loading in the background after the hero is already ready,
    // immediately warm adjacent images in the cache!
    useEffect(() => {
      if (initialized && activeEntry && getEntryMediaType(activeEntry) === MediaType.Image) {
        imageCacheRef.current?.prefetchAround(playableEntries, activeIndex, directionRef.current);
      }
    }, [initialized, playableEntries, activeIndex, activeEntry]);

    const scopeControl = resourceScope ? (
      <div className="media-player-scope-inline" title={t("mediaPlayer.scope.hint")}>
        {configuredPaths !== undefined ? (
          <select
            aria-label={t("mediaPlayer.scope.label")}
            value={scope}
            onChange={(event) => changeScope(event.target.value as MediaBrowseScope)}
          >
            <option value="resource">{t("mediaPlayer.scope.resource")}</option>
            <option value="configured">{t("mediaPlayer.scope.configured")}</option>
          </select>
        ) : null}
      </div>
    ) : null;

    const showStandaloneScopeBar = resourceScope && (!activeEntry || !isLightbox);

    /* eslint-disable jsx-a11y/no-noninteractive-tabindex -- This named player region intentionally receives focus for file-navigation shortcuts, while its native controls keep their own keys. */
    return (
      <div
        {...otherProps}
        ref={root}
        aria-label={t("mediaPlayer.title")}
        className={`media-player w-full h-full ${isLightbox ? "is-lightbox" : ""} ${otherProps.className || ""}`}
        role="region"
        tabIndex={0}
      >
        {showStandaloneScopeBar && (
          <div className="media-player-scope" title={t("mediaPlayer.scope.hint")}>
            <label>
              <span>{t("mediaPlayer.scope.label")}</span>
              {configuredPaths !== undefined ? (
                <select
                  aria-label={t("mediaPlayer.scope.label")}
                  value={scope}
                  onChange={(event) => changeScope(event.target.value as MediaBrowseScope)}
                >
                  <option value="resource">{t("mediaPlayer.scope.resource")}</option>
                  <option value="configured">{t("mediaPlayer.scope.configured")}</option>
                </select>
              ) : (
                <span>{t("mediaPlayer.scope.resource")}</span>
              )}
            </label>
            <span>{scopedEntries.length}</span>
          </div>
        )}
        {loading ? (
          <div className="media-player-empty">
            <Spinner />
            <span>{t("mediaPlayer.loadingFiles")}</span>
          </div>
        ) : !activeEntry ? (
          <div className="media-player-empty">
            <span>
              {t(
                error
                  ? "mediaPlayer.filesFailed"
                  : scope === "configured"
                    ? "mediaPlayer.scope.configuredEmpty"
                    : "mediaPlayer.noFiles",
              )}
            </span>
            {error && (
              <button
                className="media-player-button"
                type="button"
                onClick={() => setLoadAttempt((value) => value + 1)}
              >
                {t("mediaPlayer.retry")}
              </button>
            )}
          </div>
        ) : (
          <MediaPlayerLayout
            ref={rendererRef}
            activeEntry={activeEntry}
            activeIndex={activeIndex}
            autoPlay={autoPlay}
            canLoadThumbnails={heroReadyForThumbs}
            canTogglePresentation={Boolean(host)}
            currentInitialized={initialized}
            entries={scopedEntries}
            filmstripVisible={filmstripVisible}
            getMediaType={getEntryMediaType}
            imageCache={imageCacheRef.current}
            imageViewState={imageViewState}
            imageWheelMode={imageWheelMode}
            isFullscreen={isFullscreen}
            isLightbox={isLightbox}
            leftPanelCollapsed={collapsed}
            playableEntries={playableEntries}
            playing={playing}
            previewStates={previewStates}
            renderFooterExtra={renderFooterExtra}
            renderOperations={renderOperations}
            scopeControl={!showStandaloneScopeBar ? scopeControl : null}
            onClose={host?.close}
            onEntryClick={handleEntryClick}
            onImageViewStateChange={setImageViewState}
            onLoad={loaded}
            onNextEntry={next}
            onOpenAlternative={
              !canOpenAlternative || canOpenAlternative(activeEntry.playPath || activeEntry.path)
                ? onOpenAlternative
                : undefined
            }
            onPrevEntry={previous}
            onPreviewStateChange={previewChanged}
            onResetFit={() => rendererRef.current?.resetFit()}
            onRotateLeft={() => rendererRef.current?.rotateLeft()}
            onRotateRight={() => rendererRef.current?.rotateRight()}
            onSelectIndex={selectIndex}
            onToggleCollapse={() => setCollapsed((value) => !value)}
            onToggleFilmstrip={toggleFilmstrip}
            onToggleFullscreen={toggleFullscreen}
            onToggleImageWheelMode={toggleImageWheelMode}
            onTogglePresentation={togglePresentation}
            onVideoEnded={() => {
              if (autoPlay) next();
            }}
            onVideoPause={() => setPlaying(false)}
            onVideoPlay={() => setPlaying(true)}
            onZoomActualSize={() => rendererRef.current?.zoomActualSize()}
            onZoomIn={() => rendererRef.current?.zoomIn()}
            onZoomOut={() => rendererRef.current?.zoomOut()}
          />
        )}
      </div>
    );
    /* eslint-enable jsx-a11y/no-noninteractive-tabindex */
  },
);

MediaPlayer.displayName = "MediaPlayer";
export default MediaPlayer;
