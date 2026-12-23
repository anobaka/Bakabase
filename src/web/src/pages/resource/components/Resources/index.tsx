"use client";

import type { GridCellProps } from "react-virtualized";
import type { RectSelectionEnd, RectSelectionMode } from "./useRectSelection";

import { AutoSizer, CellMeasurer, CellMeasurerCache, Grid } from "react-virtualized";
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useUpdate, useUpdateEffect } from "react-use";

import { useRectSelection } from "./useRectSelection";

const DefaultRowHeight = 180;
/** Subtle upward reveal (px) after prepending a previous page from scrollTop === 0,
 *  so the bottom of the newly loaded page peeks into view while keeping the previous
 *  first row clearly anchored just below it. */
const TopPrependPeekPx = 72;
/** Minimum silence (ms) between wheel events after scrolling up to top before arming
 *  previous-page loading, preventing macOS trackpad inertia from triggering accidentally. */
const TopWheelGestureGapMs = 150;
/** Accumulated upward wheel delta (px) while armed at top required to trigger load-previous. */
const TopWheelTriggerDeltaPx = 60;
/** Cooldown (ms) between consecutive top-load triggers. */
const TopWheelCooldownMs = 250;

type ItemKey = string | number;

type KeysTransition =
  | { kind: "same" }
  | { kind: "append" }
  | { kind: "prepend"; count: number }
  | { kind: "reset" };

const classifyKeysTransition = (
  prev: readonly ItemKey[] | undefined,
  next: readonly ItemKey[] | undefined,
): KeysTransition => {
  if (!prev || !next) return { kind: "same" };
  if (prev === next) return { kind: "same" };

  if (prev.length === next.length) {
    for (let i = 0; i < prev.length; i++) {
      if (prev[i] !== next[i]) return { kind: "reset" };
    }

    return { kind: "same" };
  }

  if (prev.length > 0 && next.length > prev.length) {
    let matchesPrefix = true;

    for (let i = 0; i < prev.length; i++) {
      if (next[i] !== prev[i]) {
        matchesPrefix = false;
        break;
      }
    }
    if (matchesPrefix) return { kind: "append" };

    const prependCount = next.length - prev.length;
    let matchesSuffix = true;

    for (let i = 0; i < prev.length; i++) {
      if (next[prependCount + i] !== prev[i]) {
        matchesSuffix = false;
        break;
      }
    }
    if (matchesSuffix) return { kind: "prepend", count: prependCount };
  }

  return { kind: "reset" };
};

type ScrollEvent = {
  clientHeight: number;
  clientWidth: number;
  scrollHeight: number;
  scrollLeft: number;
  scrollTop: number;
  scrollWidth: number;
};

type Props = {
  columnCount: number;
  loadMore?: () => Promise<any>;
  renderCell: ({
    columnIndex, // Horizontal (column) index of cell
    // isScrolling, // The Grid is currently being scrolled
    // isVisible, // This cell is visible within the grid (eg it is not an overscanned cell)
    key, // Unique key within array of cells
    parent, // Reference to the parent Grid (instance)
    rowIndex, // Vertical (row) index of cell
    style,
    measure,
  }: GridCellProps & { measure: () => void }) => any;
  cellCount: number;
  /** Stable ordered keys matching each cell index. Enables key-based row height caching
   *  and scroll-position anchoring when pages are prepended at the top. */
  itemKeys?: readonly ItemKey[];
  /** Incrementing token that resets the grid scroll position back to the top (e.g. page jump). */
  scrollResetToken?: number;
  onScroll?: (event: ScrollEvent) => any;
  onScrollToTop?: () => any;
  /** Padding `renderCell` bakes into every cell, excluded when hit-testing a selection
   *  rectangle so the gutter between two cards doesn't catch both of them. */
  cellInset?: number;
  /** Providing this enables drag-a-rectangle multi-selection over the grid. Receives the
   *  cell indices the rectangle currently covers, live while the pointer moves. */
  onRectSelectionChange?: (indices: number[], mode: RectSelectionMode) => any;
  onRectSelectionStart?: () => any;
  onRectSelectionEnd?: (result: RectSelectionEnd) => any;
  /** Fires right before the browser delivers the click that closes a rectangle drag, so
   *  a document-level click handler above this component can ignore that one. */
  onRectSelectionSuppressClick?: () => any;
  shouldStartRectSelection?: (event: MouseEvent) => boolean;
};

export type ResourcesRef = {
  /** Clear all cached measurements and re-measure. Use after column-count
   *  or other layout-defining changes that invalidate the cache. */
  rearrange: () => any;
  /** Re-measure all visible cells without clearing the cache. Use after
   *  content updates that may change cell height (e.g., Phase 2 data, UI
   *  option toggles like inlineDisplayName / hideResourceBorder). */
  measure: () => any;
  /** Scroll the virtualized grid back to the top immediately. */
  scrollToTop: () => any;
};

const Resources = forwardRef<ResourcesRef, Props>(
  (
    {
      columnCount,
      renderCell,
      cellCount,
      itemKeys,
      scrollResetToken,
      onScroll,
      onScrollToTop,
      cellInset = 0,
      onRectSelectionChange,
      onRectSelectionStart,
      onRectSelectionEnd,
      onRectSelectionSuppressClick,
      shouldStartRectSelection,
    },
    ref,
  ) => {
    const forceUpdate = useUpdate();
    const gridRef = useRef<any>();
    const cellMeasurementsRef = useRef(new Map<string, () => void>());
    const cellMeasureCallbacksRef = useRef(new Map<string, () => void>());
    const pendingCellMeasureKeysRef = useRef(new Set<string>());
    const measureAllPendingRef = useRef(false);
    const measurementFrameRef = useRef(0);
    const scheduleMeasurementFrameRef = useRef<() => void>(() => {});

    // Sync refs during render so keyMapper and rowHeight always reflect the current list.
    const itemKeysRef = useRef<readonly ItemKey[] | undefined>(itemKeys);
    const columnCountRef = useRef(columnCount);

    itemKeysRef.current = itemKeys;
    columnCountRef.current = columnCount;

    const measuredRowHeightsRef = useRef(new Map<string, number>());
    const measuredRowHeightSumRef = useRef(0);
    const estimatedRowHeightRef = useRef(DefaultRowHeight);
    const lastGridEstimatedRowSizeRef = useRef(DefaultRowHeight);
    const estimateSyncPendingRef = useRef(false);
    const pendingScrollDeltaRef = useRef(0);
    const scrollDeltaScheduledRef = useRef(false);
    const suppressScrollCompRef = useRef(false);
    const isPrependAnchoringRef = useRef(false);
    const scrollTopRef = useRef(0);
    const scrollLeftRef = useRef(0);
    const containerRef = useRef<HTMLDivElement | null>(null);

    // Inertia-aware upward wheel state for top-of-grid previous-page loading.
    const topTriggerArmedRef = useRef(true);
    const topWheelAccumRef = useRef(0);
    const lastWheelEventAtRef = useRef(-Infinity);
    const lastTopTriggerAtRef = useRef(-Infinity);

    const getRowCacheKey = useCallback((rowIndex: number): string => {
      const keys = itemKeysRef.current;

      if (!keys) return `${rowIndex}-0`;
      const itemKey = keys[rowIndex * columnCountRef.current];

      return itemKey !== undefined ? `k:${String(itemKey)}` : `${rowIndex}-0`;
    }, []);

    const flushPendingScrollDelta = useCallback(() => {
      scrollDeltaScheduledRef.current = false;
      const delta = pendingScrollDeltaRef.current;

      pendingScrollDeltaRef.current = 0;
      if (delta === 0 || !containerRef.current) return;
      const scroller = containerRef.current.querySelector<HTMLElement>(".ReactVirtualized__Grid");
      const baseScrollTop = scroller ? scroller.scrollTop : scrollTopRef.current;
      const nextScrollTop = Math.max(0, baseScrollTop + delta);

      scrollTopRef.current = nextScrollTop;
      if (scroller) {
        scroller.scrollTop = nextScrollTop;
      }
      // Only sync Grid's REQUESTED scroll state while anchoring a top prepend.
      // Calling scrollToPosition during normal scrolling sets scrollPositionChangeReason=REQUESTED
      // inside react-virtualized Grid, which can snap scrollTop back upward on later renders.
      if (isPrependAnchoringRef.current) {
        gridRef.current?.scrollToPosition({
          scrollLeft: scrollLeftRef.current,
          scrollTop: nextScrollTop,
        });
      }
    }, []);

    const cacheRef = useRef<CellMeasurerCache | null>(null);

    if (!cacheRef.current) {
      const cache = new CellMeasurerCache({
        // Keep unmeasured columns from inflating short or partial rows to DefaultRowHeight;
        // getRowHeightValue supplies estimatedRowHeightRef for rows not measured yet.
        defaultHeight: 1,
        defaultWidth: 160,
        fixedWidth: true,
        keyMapper: (rowIndex: number, columnIndex: number) => {
          const keys = itemKeysRef.current;

          if (!keys) return `${rowIndex}-${columnIndex}`;
          const itemKey = keys[rowIndex * columnCountRef.current + columnIndex];

          return itemKey !== undefined ? `k:${String(itemKey)}` : `${rowIndex}-${columnIndex}`;
        },
      });
      const originalSet = cache.set.bind(cache);

      cache.set = (rowIndex: number, columnIndex: number, width: number, height: number) => {
        const rowKey = getRowCacheKey(rowIndex);
        const prevMeasured = measuredRowHeightsRef.current.get(rowKey);
        const prevRowHeight =
          prevMeasured !== undefined
            ? prevMeasured
            : cache.has(rowIndex, 0)
              ? cache.rowHeight({ index: rowIndex })
              : estimatedRowHeightRef.current;

        const isPrependAnchoring = isPrependAnchoringRef.current;
        const canCompensate =
          scrollTopRef.current > 0 &&
          !suppressScrollCompRef.current &&
          (isPrependAnchoring || prevMeasured !== undefined);
        let rowTopBefore = 0;

        if (canCompensate) {
          for (let r = 0; r < rowIndex; r++) {
            const rKey = getRowCacheKey(r);
            const rHeight =
              measuredRowHeightsRef.current.get(rKey) ??
              (cache.has(r, 0) ? cache.rowHeight({ index: r }) : estimatedRowHeightRef.current);

            rowTopBefore += rHeight;
            if (rowTopBefore >= scrollTopRef.current) break;
          }
        }

        originalSet(rowIndex, columnIndex, width, height);

        const nextRowHeight = cache.rowHeight({ index: rowIndex });

        if (prevMeasured !== undefined) {
          measuredRowHeightSumRef.current += nextRowHeight - prevMeasured;
        } else {
          measuredRowHeightSumRef.current += nextRowHeight;
        }
        measuredRowHeightsRef.current.set(rowKey, nextRowHeight);
        if (measuredRowHeightsRef.current.size > 0) {
          estimatedRowHeightRef.current = Math.round(
            measuredRowHeightSumRef.current / measuredRowHeightsRef.current.size,
          );
          if (Math.abs(estimatedRowHeightRef.current - lastGridEstimatedRowSizeRef.current) >= 16) {
            estimateSyncPendingRef.current = true;
            scheduleMeasurementFrameRef.current();
          }
        }

        const delta = nextRowHeight - prevRowHeight;
        const isAboveViewport = isPrependAnchoring
          ? rowTopBefore < scrollTopRef.current
          : rowTopBefore + prevRowHeight <= scrollTopRef.current;

        if (canCompensate && delta !== 0 && isAboveViewport) {
          pendingScrollDeltaRef.current += delta;
          if (!scrollDeltaScheduledRef.current) {
            scrollDeltaScheduledRef.current = true;
            queueMicrotask(flushPendingScrollDelta);
          }
        }
      };

      cacheRef.current = cache;
    }

    const getRowHeightValue = useCallback(
      (rowIndex: number): number => {
        const cache = cacheRef.current!;
        const rowKey = getRowCacheKey(rowIndex);
        const measured = measuredRowHeightsRef.current.get(rowKey);

        if (measured !== undefined) return measured;
        if (cache.has(rowIndex, 0)) {
          return cache.rowHeight({ index: rowIndex });
        }

        return estimatedRowHeightRef.current;
      },
      [getRowCacheKey],
    );

    const gridRowHeight = useCallback(
      ({ index }: { index: number }) => getRowHeightValue(index),
      [getRowHeightValue],
    );

    const clearCache = useCallback((resetEstimate: boolean) => {
      cacheRef.current?.clearAll();
      measuredRowHeightsRef.current.clear();
      measuredRowHeightSumRef.current = 0;
      pendingScrollDeltaRef.current = 0;
      if (resetEstimate) {
        estimatedRowHeightRef.current = DefaultRowHeight;
      }
    }, []);

    const scrollToTop = useCallback(() => {
      pendingScrollDeltaRef.current = 0;
      isPrependAnchoringRef.current = false;
      scrollTopRef.current = 0;
      scrollLeftRef.current = 0;
      topTriggerArmedRef.current = true;
      topWheelAccumRef.current = 0;
      lastWheelEventAtRef.current = -Infinity;
      lastTopTriggerAtRef.current = -Infinity;
      const scroller = containerRef.current?.querySelector<HTMLElement>(".ReactVirtualized__Grid");

      if (scroller) {
        scroller.scrollTop = 0;
        scroller.scrollLeft = 0;
      }
      gridRef.current?.scrollToPosition({ scrollLeft: 0, scrollTop: 0 });
    }, []);

    const verScrollbarWidthRef = useRef(0);
    const prevContainerWidthRef = useRef<number | undefined>(undefined);

    const flushScheduledMeasurements = useCallback(() => {
      measurementFrameRef.current = 0;
      const measureAll = measureAllPendingRef.current;
      const pendingKeys = [...pendingCellMeasureKeysRef.current];
      const syncEstimate = estimateSyncPendingRef.current;

      measureAllPendingRef.current = false;
      pendingCellMeasureKeysRef.current.clear();
      estimateSyncPendingRef.current = false;

      // Hidden tabs have no usable dimensions. The container resize observer will
      // measure them when they become visible again.
      if (!containerRef.current?.clientWidth) return;
      if (measureAll) {
        for (const measure of [...cellMeasurementsRef.current.values()]) {
          measure();
        }
      } else {
        for (const key of pendingKeys) {
          cellMeasurementsRef.current.get(key)?.();
        }
      }
      if (
        syncEstimate &&
        Math.abs(estimatedRowHeightRef.current - lastGridEstimatedRowSizeRef.current) >= 16
      ) {
        forceUpdate();
      }
    }, [forceUpdate]);

    const scheduleMeasurementFrame = useCallback(() => {
      if (measurementFrameRef.current) return;
      measurementFrameRef.current = requestAnimationFrame(flushScheduledMeasurements);
    }, [flushScheduledMeasurements]);
    scheduleMeasurementFrameRef.current = scheduleMeasurementFrame;

    const measureVisibleCells = useCallback(() => {
      measureAllPendingRef.current = true;
      scheduleMeasurementFrame();
    }, [scheduleMeasurementFrame]);

    const scheduleCellMeasure = useCallback(
      (key: string) => {
        pendingCellMeasureKeysRef.current.add(key);
        scheduleMeasurementFrame();
      },
      [scheduleMeasurementFrame],
    );

    const getCellMeasureCallback = useCallback(
      (key: string) => {
        let cb = cellMeasureCallbacksRef.current.get(key);

        if (!cb) {
          cb = () => scheduleCellMeasure(key);
          cellMeasureCallbacksRef.current.set(key, cb);
        }

        return cb;
      },
      [scheduleCellMeasure],
    );

    useEffect(
      () => () => {
        cancelAnimationFrame(measurementFrameRef.current);
        measurementFrameRef.current = 0;
      },
      [],
    );

    const prevItemKeysRef = useRef<readonly ItemKey[] | undefined>(itemKeys);
    const prevScrollResetTokenRef = useRef<number | undefined>(scrollResetToken);

    useLayoutEffect(() => {
      const transition = classifyKeysTransition(prevItemKeysRef.current, itemKeys);
      const resetRequested =
        scrollResetToken !== undefined && scrollResetToken !== prevScrollResetTokenRef.current;

      prevItemKeysRef.current = itemKeys;
      prevScrollResetTokenRef.current = scrollResetToken;

      if (transition.kind === "prepend") {
        // Any heights measured during the pre-anchor render at the old scrollTop are
        // already reflected in getRowHeightValue below, so drop stale pending deltas.
        pendingScrollDeltaRef.current = 0;
        isPrependAnchoringRef.current = true;

        if (columnCount > 0 && transition.count % columnCount !== 0) {
          // Row membership shifted horizontally; clear cached per-row max heights while
          // keeping the average row-height estimate for accurate scroll anchoring.
          clearCache(false);
        }

        gridRef.current?.recomputeGridSize({ rowIndex: 0 });

        const anchorRow = columnCount > 0 ? Math.floor(transition.count / columnCount) : 0;

        if (anchorRow > 0) {
          let anchorOffset = 0;

          for (let r = 0; r < anchorRow; r++) {
            anchorOffset += getRowHeightValue(r);
          }
          const prevScrollTop = scrollTopRef.current;
          const peek =
            prevScrollTop <= 0 && anchorOffset > 0
              ? Math.min(TopPrependPeekPx, Math.floor(anchorOffset * 0.3))
              : 0;
          const targetScrollTop =
            prevScrollTop <= 0 && anchorOffset > 0
              ? Math.max(1, anchorOffset - peek)
              : anchorOffset + prevScrollTop;

          scrollTopRef.current = targetScrollTop;
          topTriggerArmedRef.current = false;
          topWheelAccumRef.current = 0;
          const scroller =
            containerRef.current?.querySelector<HTMLElement>(".ReactVirtualized__Grid");

          if (scroller) {
            scroller.scrollTop = targetScrollTop;
          }
          gridRef.current?.scrollToPosition({
            scrollLeft: scrollLeftRef.current,
            scrollTop: targetScrollTop,
          });
        }
      } else if (transition.kind === "reset") {
        isPrependAnchoringRef.current = false;
        clearCache(false);
        gridRef.current?.recomputeGridSize({ rowIndex: 0 });
        if (resetRequested) {
          scrollToTop();
        }
        measureVisibleCells();
      } else if (resetRequested) {
        scrollToTop();
      }
    }, [
      itemKeys,
      scrollResetToken,
      columnCount,
      clearCache,
      getRowHeightValue,
      measureVisibleCells,
      scrollToTop,
    ]);

    useEffect(() => {
      if (!containerRef.current) return;
      const resizeObserver = new ResizeObserver(() => {
        const clear = prevContainerWidthRef.current != containerRef.current?.clientWidth;

        prevContainerWidthRef.current = containerRef.current?.clientWidth;
        onResize(clear);
      });

      resizeObserver.observe(containerRef.current);

      return () => resizeObserver.disconnect(); // clean up
    }, []);

    const cellRenderer = useCallback(
      ({ columnIndex, key, parent, rowIndex, style, isScrolling, isVisible }: GridCellProps) => (
        <CellMeasurer
          key={key}
          cache={cacheRef.current!}
          columnIndex={columnIndex}
          parent={parent}
          rowIndex={rowIndex}
        >
          {({ measure }) => {
            const cell = renderCell({
              columnIndex,
              key,
              parent,
              rowIndex,
              style,
              measure: getCellMeasureCallback(key),
              isScrolling,
              isVisible,
            });

            if (!cell) return null;

            return React.cloneElement(cell, {
              ref: (node: HTMLElement | null) => {
                if (node) {
                  cellMeasurementsRef.current.set(key, measure);
                } else {
                  cellMeasurementsRef.current.delete(key);
                  cellMeasureCallbacksRef.current.delete(key);
                  pendingCellMeasureKeysRef.current.delete(key);
                }
              },
            });
          }}
        </CellMeasurer>
      ),
      [renderCell, getCellMeasureCallback],
    );

    useUpdateEffect(() => {
      onResize(true);
    }, [columnCount]);

    const onResize = (shouldClearCache: boolean = false) => {
      if (!containerRef.current?.clientWidth) return;
      if (shouldClearCache) {
        suppressScrollCompRef.current = true;
        // todo: clear cache will cause the grid scrolls to bottom when height downsized which may trigger load more behavior.
        clearCache(true);
        // Reset Grid's row offsets as well as CellMeasurer's DOM-size cache.
        gridRef.current?.recomputeGridSize();
        forceUpdate();
        suppressScrollCompRef.current = false;
      }
      // Grid.measureAllCells() only reads cached row sizes; CellMeasurer's
      // measure callbacks are what actually read the mounted DOM again.
      measureVisibleCells();
    };

    useImperativeHandle(ref, () => ({
      rearrange: () => {
        onResize(true);
      },
      measure: () => {
        measureVisibleCells();
      },
      scrollToTop,
    }));

    const containerWidth = containerRef.current?.clientWidth ?? 0;
    const columnWidth = (containerWidth - verScrollbarWidthRef.current) / columnCount;

    const [rectSelecting, setRectSelecting] = useState(false);

    const rectOverlayRef = useRectSelection({
      containerRef,
      cellCount,
      columnCount,
      columnWidth,
      getRowHeight: getRowHeightValue,
      cellInset,
      onStart: onRectSelectionStart,
      onChange: onRectSelectionChange,
      onEnd: onRectSelectionEnd,
      onActiveChange: setRectSelecting,
      onSuppressClick: onRectSelectionSuppressClick,
      shouldStart: shouldStartRectSelection,
    });

    // While a rectangle is being dragged the cells must not react to the pointer, or
    // hover-zoomed covers and preview popups fight the drag. Leaving the key out when
    // idle preserves the Grid's own isScrolling-driven value.
    const gridContainerStyle = useMemo(
      () =>
        rectSelecting
          ? ({ overflow: "visible", pointerEvents: "none" } as const)
          : ({ overflow: "visible" } as const),
      [rectSelecting],
    );

    const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      if (rectSelecting) return;
      isPrependAnchoringRef.current = false;

      const deltaY =
        e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const now = performance.now();
      const prevWheelAt = lastWheelEventAtRef.current;

      lastWheelEventAtRef.current = now;

      if (deltaY >= 0 || scrollTopRef.current > 0) {
        topWheelAccumRef.current = 0;

        return;
      }

      if (!topTriggerArmedRef.current) {
        // Ignore continuous inertia events right after reaching scrollTop === 0;
        // arm only after a clear pause separating the next deliberate upward gesture.
        if (now - prevWheelAt >= TopWheelGestureGapMs) {
          topTriggerArmedRef.current = true;
          topWheelAccumRef.current = 0;
        } else {
          return;
        }
      }

      if (now - lastTopTriggerAtRef.current < TopWheelCooldownMs) {
        return;
      }

      if (now - prevWheelAt >= TopWheelGestureGapMs) {
        topWheelAccumRef.current = 0;
      }

      topWheelAccumRef.current += -deltaY;
      if (topWheelAccumRef.current >= TopWheelTriggerDeltaPx) {
        topWheelAccumRef.current = 0;
        lastTopTriggerAtRef.current = now;
        onScrollToTop?.();
      }
    };

    function renderGrid() {
      lastGridEstimatedRowSizeRef.current = estimatedRowHeightRef.current;

      return (
        <div
          ref={(r) => {
            if (!containerRef.current) {
              containerRef.current = r;
              forceUpdate();
            }
          }}
          className={`grow min-h-[0] overflow-hidden relative ${
            rectSelecting ? "select-none" : ""
          }`}
          onWheel={handleWheel}
        >
          {containerRef.current && (
            <AutoSizer>
              {({ height, width }) => (
                <Grid
                  cellRenderer={cellRenderer}
                  ref={gridRef}
                  // height={containerHeight}
                  // width={containerWidth}
                  columnCount={columnCount}
                  columnWidth={columnWidth}
                  containerStyle={gridContainerStyle}
                  estimatedRowSize={estimatedRowHeightRef.current}
                  height={height}
                  overscanIndicesGetter={({
                    cellCount,
                    overscanCellsCount,
                    startIndex,
                    stopIndex,
                  }) => ({
                    overscanStartIndex: Math.max(0, startIndex - overscanCellsCount),
                    overscanStopIndex: Math.min(cellCount - 1, stopIndex + overscanCellsCount),
                  })}
                  overscanRowCount={2}
                  rowCount={Math.ceil(cellCount / columnCount)}
                  rowHeight={gridRowHeight}
                  // Grid freezes already-rendered cells while it believes it is scrolling,
                  // which would hold the selection highlight stale for the whole of an
                  // edge auto-scroll. Drop the debounce for the duration of the drag.
                  scrollingResetTimeInterval={rectSelecting ? 0 : undefined}
                  width={width}
                  onScroll={(e) => {
                    if (Math.abs(e.scrollTop - scrollTopRef.current) > 1) {
                      isPrependAnchoringRef.current = false;
                    }
                    scrollTopRef.current = e.scrollTop;
                    scrollLeftRef.current = e.scrollLeft;
                    if (e.scrollTop > 0) {
                      topTriggerArmedRef.current = false;
                      topWheelAccumRef.current = 0;
                    }
                    onScroll?.(e);
                  }}
                  onScrollbarPresenceChange={(e) => {
                    const newWidth = e.vertical ? e.size : 0;
                    if (newWidth != verScrollbarWidthRef.current) {
                      verScrollbarWidthRef.current = newWidth;
                      // Keep measured row heights while the scrollbar changes.
                      // Resetting them to estimates can toggle the scrollbar
                      // repeatedly before the real card heights are measured.
                      forceUpdate();
                      onResize();
                    }
                  }}
                />
              )}
            </AutoSizer>
          )}
          {/* Selection rectangle. Positioned imperatively by useRectSelection so that
              dragging it never re-renders the grid. */}
          <div
            ref={rectOverlayRef}
            className={
              "resource-selection-rectangle hidden absolute z-30 pointer-events-none rounded-sm border border-primary bg-primary/20"
            }
          />
        </div>
      );
    }

    return renderGrid();
  },
);

export default React.memo(Resources);
