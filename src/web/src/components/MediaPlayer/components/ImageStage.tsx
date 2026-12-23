"use client";

import type { MediaPlayerEntry } from "../types";
import type { ImageDecodeCache } from "../imageCache";
import type { ImageWheelMode } from "../imagePreferences";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { TbChevronLeft, TbChevronRight } from "react-icons/tb";
import { useTranslation } from "react-i18next";

import { Spinner } from "@/components/bakaui";

export interface ImageViewState {
  scale: number;
  fitScale: number;
  isFit: boolean;
  rotation: number;
  naturalWidth: number;
  naturalHeight: number;
}

export interface ImageStageRef {
  getImageElement: () => HTMLImageElement | null;
  zoomIn: () => void;
  zoomOut: () => void;
  resetFit: () => void;
  zoomActualSize: () => void;
  rotateLeft: () => void;
  rotateRight: () => void;
}

interface ImageStageProps {
  entry: MediaPlayerEntry;
  sourceUrl: string;
  cache: ImageDecodeCache;
  attempt: number;
  wheelMode: ImageWheelMode;
  canGoPrevious: boolean;
  canGoNext: boolean;
  onPrevEntry: () => void;
  onNextEntry: () => void;
  onLoadSuccess: (meta: { width: number; height: number }) => void;
  onLoadStart: () => void;
  onLoadError: () => void;
  onViewStateChange?: (state: ImageViewState) => void;
  onUserActivity?: () => void;
}

interface TransformState {
  scale: number;
  x: number;
  y: number;
  rotation: number;
}

interface PreviousFrame {
  url: string;
  name: string;
  width: number;
  height: number;
  transform: string;
}

const WHEEL_NAV_THRESHOLD = 45;
const WHEEL_NAV_COOLDOWN = 140;
const WHEEL_NAV_GESTURE_GAP = 180;
const SPINNER_DELAY_MS = 150;
const FIT_SNAP_TOLERANCE = 0.025;

const computeFitScale = (
  stageW: number,
  stageH: number,
  naturalW: number,
  naturalH: number,
  rotation: number,
): number => {
  if (stageW <= 0 || stageH <= 0 || naturalW <= 0 || naturalH <= 0) {
    return 1;
  }
  const rotated = Math.abs(rotation) % 180 === 90;
  const effW = rotated ? naturalH : naturalW;
  const effH = rotated ? naturalW : naturalH;
  const fit = Math.min(stageW / effW, stageH / effH);

  // Avoid blowing up tiny icons into huge blurry pixels, while fitting regular photos/comics cleanly.
  if (naturalW < 256 && naturalH < 256) {
    return Math.min(fit, 2);
  }

  return fit;
};

const clampPan = (
  x: number,
  y: number,
  scale: number,
  stageW: number,
  stageH: number,
  naturalW: number,
  naturalH: number,
  rotation: number,
): { x: number; y: number } => {
  if (stageW <= 0 || stageH <= 0 || naturalW <= 0 || naturalH <= 0) {
    return { x: 0, y: 0 };
  }
  const rotated = Math.abs(rotation) % 180 === 90;
  const effW = (rotated ? naturalH : naturalW) * scale;
  const effH = (rotated ? naturalW : naturalH) * scale;
  const maxX = effW > stageW ? (effW - stageW) / 2 : 0;
  const maxY = effH > stageH ? (effH - stageH) / 2 : 0;

  return {
    x: maxX === 0 ? 0 : Math.max(-maxX, Math.min(maxX, x)),
    y: maxY === 0 ? 0 : Math.max(-maxY, Math.min(maxY, y)),
  };
};

const ImageStage = forwardRef<ImageStageRef, ImageStageProps>((props, ref) => {
  const {
    entry,
    sourceUrl,
    cache,
    attempt,
    wheelMode,
    canGoPrevious,
    canGoNext,
    onPrevEntry,
    onNextEntry,
    onLoadSuccess,
    onLoadStart,
    onLoadError,
    onViewStateChange,
    onUserActivity,
  } = props;

  const { t } = useTranslation();
  const stageRef = useRef<HTMLDivElement>(null);
  const activeImgRef = useRef<HTMLImageElement>(null);
  const rafRef = useRef<number | null>(null);
  const stageSizeRef = useRef({ width: 0, height: 0 });
  const naturalSizeRef = useRef({ width: 0, height: 0 });
  const transformRef = useRef<TransformState>({ scale: 1, x: 0, y: 0, rotation: 0 });
  const isFitRef = useRef(true);
  const isAnimatedRef = useRef(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const wheelNavRef = useRef({ accumulated: 0, lastWheel: -Infinity, lastNav: -Infinity });
  const activeUrlRef = useRef(sourceUrl);
  const activeAttemptRef = useRef(attempt);

  const cachedNow = cache.getReady(sourceUrl);
  const [activeReady, setActiveReady] = useState<boolean>(() => cachedNow !== null);
  const [showSpinner, setShowSpinner] = useState(false);
  const [previousFrame, setPreviousFrame] = useState<PreviousFrame | null>(null);
  const [isPannable, setIsPannable] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const lastCommittedFrameRef = useRef<{
    url: string;
    name: string;
    width: number;
    height: number;
  } | null>(
    cachedNow
      ? {
          url: sourceUrl,
          name: entry.name,
          width: cachedNow.naturalWidth,
          height: cachedNow.naturalHeight,
        }
      : null,
  );

  // Keep latest callbacks in refs so native wheel/pointer listeners never rebind.
  const latestRef = useRef({
    wheelMode,
    canGoPrevious,
    canGoNext,
    onPrevEntry,
    onNextEntry,
    onLoadSuccess,
    onLoadStart,
    onLoadError,
    onViewStateChange,
    onUserActivity,
  });

  latestRef.current = {
    wheelMode,
    canGoPrevious,
    canGoNext,
    onPrevEntry,
    onNextEntry,
    onLoadSuccess,
    onLoadStart,
    onLoadError,
    onViewStateChange,
    onUserActivity,
  };

  const applyTransformToDom = useCallback((animate = false) => {
    const img = activeImgRef.current;

    if (!img) return;
    const { scale, x, y, rotation } = transformRef.current;
    const { width: nw, height: nh } = naturalSizeRef.current;
    const { width: sw, height: sh } = stageSizeRef.current;

    if (nw > 0 && nh > 0 && sw > 0 && sh > 0) {
      img.style.width = `${nw}px`;
      img.style.height = `${nh}px`;
      img.style.maxWidth = "none";
      img.style.maxHeight = "none";
    } else {
      img.style.width = "";
      img.style.height = "";
      img.style.maxWidth = "100%";
      img.style.maxHeight = "100%";
    }
    isAnimatedRef.current = animate;
    img.style.transition = animate ? "transform 160ms cubic-bezier(0.2, 0.8, 0.2, 1)" : "none";
    img.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale}) rotate(${rotation}deg)`;

    const rotated = Math.abs(rotation) % 180 === 90;
    const effW = (rotated ? nh : nw) * scale;
    const effH = (rotated ? nw : nh) * scale;
    const pannable = sw > 0 && sh > 0 && (effW > sw + 1.5 || effH > sh + 1.5);

    setIsPannable((prev) => (prev === pannable ? prev : pannable));

    const fitScale = computeFitScale(sw, sh, nw, nh, rotation);

    latestRef.current.onViewStateChange?.({
      scale,
      fitScale,
      isFit: isFitRef.current,
      rotation: ((rotation % 360) + 360) % 360,
      naturalWidth: nw,
      naturalHeight: nh,
    });
  }, []);

  const scheduleTransform = useCallback(
    (animate = false) => {
      if (animate || (typeof document !== "undefined" && document.hidden)) {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        applyTransformToDom(animate);

        return;
      }
      if (rafRef.current !== null) return;
      let fired = false;
      const id = requestAnimationFrame(() => {
        fired = true;
        rafRef.current = null;
        applyTransformToDom(false);
      });

      if (!fired) {
        rafRef.current = id;
      }
    },
    [applyTransformToDom],
  );

  const resetToFit = useCallback(
    (animate = false, rotation = 0) => {
      const { width: sw, height: sh } = stageSizeRef.current;
      const { width: nw, height: nh } = naturalSizeRef.current;
      const fitScale = computeFitScale(sw, sh, nw, nh, rotation);

      transformRef.current = { scale: fitScale, x: 0, y: 0, rotation };
      isFitRef.current = true;
      // Apply synchronously on fit/reset so newly loaded high-res images never flash 1 frame unscaled.
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      applyTransformToDom(animate);
    },
    [applyTransformToDom],
  );

  const zoomAtPoint = useCallback(
    (nextScaleRaw: number, clientX?: number, clientY?: number, animate = false) => {
      const { width: sw, height: sh } = stageSizeRef.current;
      const { width: nw, height: nh } = naturalSizeRef.current;

      if (sw <= 0 || sh <= 0 || nw <= 0 || nh <= 0) return;

      const prev = transformRef.current;
      const fitScale = computeFitScale(sw, sh, nw, nh, prev.rotation);
      const minScale = Math.min(fitScale * 0.5, 0.1);
      const maxScale = Math.max(fitScale * 12, 8);
      let nextScale = Math.max(minScale, Math.min(maxScale, nextScaleRaw));

      // Snap cleanly back to exact fit when zooming down near fit scale.
      if (
        nextScale < prev.scale &&
        Math.abs(nextScale - fitScale) / Math.max(fitScale, 0.001) <= FIT_SNAP_TOLERANCE
      ) {
        nextScale = fitScale;
      }

      let nextX = prev.x;
      let nextY = prev.y;

      if (clientX !== undefined && clientY !== undefined && stageRef.current) {
        const rect = stageRef.current.getBoundingClientRect();
        const cx = clientX - (rect.left + rect.width / 2);
        const cy = clientY - (rect.top + rect.height / 2);
        const ratio = nextScale / Math.max(prev.scale, 0.0001);

        nextX = cx - (cx - prev.x) * ratio;
        nextY = cy - (cy - prev.y) * ratio;
      } else {
        const ratio = nextScale / Math.max(prev.scale, 0.0001);

        nextX = prev.x * ratio;
        nextY = prev.y * ratio;
      }

      const clamped = clampPan(nextX, nextY, nextScale, sw, sh, nw, nh, prev.rotation);

      transformRef.current = {
        scale: nextScale,
        x: clamped.x,
        y: clamped.y,
        rotation: prev.rotation,
      };
      isFitRef.current =
        Math.abs(nextScale - fitScale) / Math.max(fitScale, 0.001) <= FIT_SNAP_TOLERANCE &&
        Math.abs(clamped.x) < 1 &&
        Math.abs(clamped.y) < 1;
      scheduleTransform(animate);
    },
    [scheduleTransform],
  );

  const rotateBy = useCallback(
    (deltaDeg: number) => {
      const nextRotation = transformRef.current.rotation + deltaDeg;
      const { width: sw, height: sh } = stageSizeRef.current;
      const { width: nw, height: nh } = naturalSizeRef.current;
      const nextFit = computeFitScale(sw, sh, nw, nh, nextRotation);

      transformRef.current = { scale: nextFit, x: 0, y: 0, rotation: nextRotation };
      isFitRef.current = true;
      scheduleTransform(true);
    },
    [scheduleTransform],
  );

  useImperativeHandle(
    ref,
    () => ({
      getImageElement: () => activeImgRef.current,
      zoomIn: () => zoomAtPoint(transformRef.current.scale * 1.25, undefined, undefined, true),
      zoomOut: () => zoomAtPoint(transformRef.current.scale / 1.25, undefined, undefined, true),
      resetFit: () => resetToFit(true, transformRef.current.rotation),
      zoomActualSize: () => zoomAtPoint(1, undefined, undefined, true),
      rotateLeft: () => rotateBy(-90),
      rotateRight: () => rotateBy(90),
    }),
    [zoomAtPoint, resetToFit, rotateBy],
  );

  // Measure stage dimensions and keep fitted images responsive on window resize.
  useLayoutEffect(() => {
    const el = stageRef.current;

    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();

      stageSizeRef.current = { width: rect.width, height: rect.height };
      if (naturalSizeRef.current.width > 0) {
        if (isFitRef.current) {
          resetToFit(false, transformRef.current.rotation);
        } else {
          const prev = transformRef.current;
          const clamped = clampPan(
            prev.x,
            prev.y,
            prev.scale,
            rect.width,
            rect.height,
            naturalSizeRef.current.width,
            naturalSizeRef.current.height,
            prev.rotation,
          );

          transformRef.current = { ...prev, x: clamped.x, y: clamped.y };
          applyTransformToDom(false);
        }
      }
    };

    updateSize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateSize);

    if (typeof observer?.observe !== "function") return;
    observer.observe(el);

    return () => observer.disconnect?.();
  }, [resetToFit, applyTransformToDom]);

  // Handle source transitions with double-buffered zero-flicker swap.
  useEffect(() => {
    const prevUrl = activeUrlRef.current;
    const prevAttempt = activeAttemptRef.current;
    const changed = prevUrl !== sourceUrl || prevAttempt !== attempt;

    activeUrlRef.current = sourceUrl;
    activeAttemptRef.current = attempt;

    if (changed && attempt > 0) {
      cache.invalidate(sourceUrl);
    }

    const hit = attempt === 0 ? cache.getReady(sourceUrl) : null;

    if (hit) {
      naturalSizeRef.current = { width: hit.naturalWidth, height: hit.naturalHeight };
      lastCommittedFrameRef.current = {
        url: sourceUrl,
        name: entry.name,
        width: hit.naturalWidth,
        height: hit.naturalHeight,
      };
      setPreviousFrame(null);
      setActiveReady(true);
      setShowSpinner(false);
      resetToFit(false, 0);
      latestRef.current.onLoadSuccess({ width: hit.naturalWidth, height: hit.naturalHeight });

      return;
    }

    // Preserve currently visible image underneath while the next image loads so the stage never flashes black.
    if (lastCommittedFrameRef.current && lastCommittedFrameRef.current.url !== sourceUrl) {
      const { scale, x, y, rotation } = transformRef.current;

      setPreviousFrame({
        ...lastCommittedFrameRef.current,
        transform: `translate3d(${x}px, ${y}px, 0) scale(${scale}) rotate(${rotation}deg)`,
      });
    } else if (!lastCommittedFrameRef.current) {
      setPreviousFrame(null);
    }

    setActiveReady(false);
    setShowSpinner(false);
    latestRef.current.onLoadStart();

    const spinnerTimer = setTimeout(() => {
      if (activeUrlRef.current === sourceUrl && activeAttemptRef.current === attempt) {
        setShowSpinner(true);
      }
    }, SPINNER_DELAY_MS);

    return () => clearTimeout(spinnerTimer);
  }, [sourceUrl, attempt, cache, entry.name, resetToFit]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    },
    [],
  );

  const commitActiveImageLoaded = useCallback(
    (img: HTMLImageElement, urlForLoad: string, attemptForLoad: number) => {
      if (activeUrlRef.current !== urlForLoad || activeAttemptRef.current !== attemptForLoad) {
        return;
      }
      const meta = cache.markReady(urlForLoad, img);

      naturalSizeRef.current = { width: meta.naturalWidth, height: meta.naturalHeight };
      lastCommittedFrameRef.current = {
        url: urlForLoad,
        name: entry.name,
        width: meta.naturalWidth,
        height: meta.naturalHeight,
      };
      setActiveReady(true);
      setShowSpinner(false);
      setPreviousFrame(null);
      resetToFit(false, 0);
      latestRef.current.onLoadSuccess({ width: meta.naturalWidth, height: meta.naturalHeight });
    },
    [cache, entry.name, resetToFit],
  );

  const handleImgLoad = useCallback(
    (event: React.SyntheticEvent<HTMLImageElement>) => {
      const img = event.currentTarget;
      const urlForLoad = sourceUrl;
      const attemptForLoad = attempt;

      // If decode() is supported and image isn't already known decoded, wait for off-thread decode
      // only when we have a previous frame holding steady (so first-paint/tests stay instant).
      if (previousFrame && typeof img.decode === "function") {
        void img.decode().then(
          () => commitActiveImageLoaded(img, urlForLoad, attemptForLoad),
          () => commitActiveImageLoaded(img, urlForLoad, attemptForLoad),
        );
      } else {
        commitActiveImageLoaded(img, urlForLoad, attemptForLoad);
      }
    },
    [sourceUrl, attempt, previousFrame, commitActiveImageLoaded],
  );

  const handleImgError = useCallback(() => {
    if (activeUrlRef.current !== sourceUrl || activeAttemptRef.current !== attempt) {
      return;
    }
    cache.invalidate(sourceUrl);
    setPreviousFrame(null);
    setShowSpinner(false);
    setActiveReady(false);
    latestRef.current.onLoadError();
  }, [sourceUrl, attempt, cache]);

  // Native non-passive wheel listener for smooth pointer-centered zoom or page navigation.
  useEffect(() => {
    const el = stageRef.current;

    if (!el) return;

    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented || !event.deltaY) return;
      const state = latestRef.current;

      state.onUserActivity?.();

      const lineFactor =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 24
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? Math.max(el.clientHeight, 100)
            : 1;
      const deltaY = event.deltaY * lineFactor;
      const deltaX = event.deltaX * lineFactor;

      // Horizontal swipe / trackpad gesture navigates prev/next when image is fitted.
      if (Math.abs(deltaX) > Math.abs(deltaY) && isFitRef.current && !event.ctrlKey && !event.metaKey) {
        return;
      }

      const shouldZoom =
        event.ctrlKey ||
        event.metaKey ||
        (state.wheelMode === "zoom" && !event.shiftKey);

      if (shouldZoom) {
        event.preventDefault();
        event.stopPropagation();
        // Trackpad pinch sets ctrlKey with smaller deltaY; amplify slightly for natural sensitivity.
        const sensitivity = event.ctrlKey || event.metaKey ? 0.008 : 0.0018;
        const factor = Math.exp(-deltaY * sensitivity);

        zoomAtPoint(transformRef.current.scale * factor, event.clientX, event.clientY, false);

        return;
      }

      // Navigate mode (or Shift + wheel in zoom mode) switches prev/next.
      const forward = deltaY > 0;

      if (!(forward ? state.canGoNext : state.canGoPrevious)) {
        wheelNavRef.current.accumulated = 0;

        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const now = performance.now();
      const nav = wheelNavRef.current;

      if (now - nav.lastNav < WHEEL_NAV_COOLDOWN) {
        nav.accumulated = 0;
        nav.lastWheel = now;

        return;
      }
      if (now - nav.lastWheel > WHEEL_NAV_GESTURE_GAP || Math.sign(nav.accumulated) !== Math.sign(deltaY)) {
        nav.accumulated = 0;
      }
      nav.accumulated += deltaY;
      nav.lastWheel = now;
      if (Math.abs(nav.accumulated) < WHEEL_NAV_THRESHOLD) return;
      nav.accumulated = 0;
      nav.lastNav = now;
      if (forward) state.onNextEntry();
      else state.onPrevEntry();
    };

    el.addEventListener("wheel", onWheel, { passive: false });

    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAtPoint]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    latestRef.current.onUserActivity?.();
    if (event.button !== 0 || !isPannable) return;
    if ((event.target as Element).closest("button")) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: transformRef.current.x,
      originY: transformRef.current.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    latestRef.current.onUserActivity?.();
    const drag = dragRef.current;

    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const prev = transformRef.current;
    const { width: sw, height: sh } = stageSizeRef.current;
    const { width: nw, height: nh } = naturalSizeRef.current;
    const clamped = clampPan(
      drag.originX + dx,
      drag.originY + dy,
      prev.scale,
      sw,
      sh,
      nw,
      nh,
      prev.rotation,
    );

    transformRef.current = { ...prev, x: clamped.x, y: clamped.y };
    isFitRef.current = false;
    scheduleTransform(false);
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragRef.current = null;
    setIsDragging(false);
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest("button")) return;
    const { width: sw, height: sh } = stageSizeRef.current;
    const { width: nw, height: nh } = naturalSizeRef.current;

    if (sw <= 0 || sh <= 0 || nw <= 0 || nh <= 0) return;

    const fitScale = computeFitScale(sw, sh, nw, nh, transformRef.current.rotation);

    if (isFitRef.current) {
      const targetScale = fitScale < 0.85 ? 1 : Math.max(2, fitScale * 2);

      zoomAtPoint(targetScale, event.clientX, event.clientY, true);
    } else {
      resetToFit(true, transformRef.current.rotation);
    }
  };

  return (
    <div
      ref={stageRef}
      className={`image-stage ${isPannable ? "is-pannable" : ""} ${isDragging ? "is-dragging" : ""}`}
      data-image-stage="true"
      onDoubleClick={handleDoubleClick}
      onPointerCancel={endDrag}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
    >
      <img
        key={attempt > 0 ? `${sourceUrl}:${attempt}` : "active-stage-image"}
        ref={activeImgRef}
        alt={entry.name}
        className={`image-stage-layer image-stage-active ${activeReady ? "is-ready" : "is-pending"}`}
        decoding="async"
        draggable={false}
        src={sourceUrl}
        {...({ fetchpriority: "high" } as React.ImgHTMLAttributes<HTMLImageElement>)}
        onError={handleImgError}
        onLoad={handleImgLoad}
      />
      {previousFrame && !activeReady && (
        <img
          alt={previousFrame.name}
          aria-hidden="true"
          className="image-stage-layer image-stage-previous"
          draggable={false}
          src={previousFrame.url}
          style={{
            width: previousFrame.width > 0 ? `${previousFrame.width}px` : undefined,
            height: previousFrame.height > 0 ? `${previousFrame.height}px` : undefined,
            maxWidth: previousFrame.width > 0 ? "none" : "100%",
            maxHeight: previousFrame.height > 0 ? "none" : "100%",
            transform: previousFrame.transform,
          }}
        />
      )}

      {canGoPrevious && (
        <button
          aria-label={t("mediaPlayer.previous")}
          className="image-stage-nav image-stage-nav-prev"
          title={t("mediaPlayer.previous")}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPrevEntry();
          }}
        >
          <TbChevronLeft size={28} />
        </button>
      )}

      {canGoNext && (
        <button
          aria-label={t("mediaPlayer.next")}
          className="image-stage-nav image-stage-nav-next"
          title={t("mediaPlayer.next")}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNextEntry();
          }}
        >
          <TbChevronRight size={28} />
        </button>
      )}

      {showSpinner && !activeReady && (
        <div
          className={`image-stage-loading ${previousFrame ? "is-subtle" : ""}`}
          role="status"
        >
          <Spinner size={previousFrame ? "sm" : "lg"} />
          <span>{t("mediaPlayer.loadingMedia")}</span>
        </div>
      )}
    </div>
  );
});

ImageStage.displayName = "ImageStage";

export default ImageStage;
