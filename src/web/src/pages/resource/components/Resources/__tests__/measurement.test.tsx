import type { ResourcesRef } from "..";

import * as React from "react";
import { createRoot } from "react-dom/client";
import { Grid } from "react-virtualized";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Resources from "..";

const act = (React as unknown as { act: (scope: () => void) => void }).act;

// Keep the real AutoSizer, Grid and CellMeasurer. jsdom only supplies the boxes
// a browser would measure, so assertions exercise the virtualized row offsets.
let viewportWidth = 600;
const viewportHeight = 600;
let hidden = false;
let frames = new Map<number, FrameRequestCallback>();
let nextFrameId = 1;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let resourcesRef: React.RefObject<ResourcesRef>;
let resizeObservers: TestResizeObserver[] = [];

class TestResizeObserver {
  targets = new Set<Element>();

  constructor(public callback: ResizeObserverCallback) {
    resizeObservers.push(this);
  }

  observe(target: Element) {
    this.targets.add(target);
  }

  unobserve(target: Element) {
    this.targets.delete(target);
  }

  disconnect() {
    this.targets.clear();
  }

  trigger() {
    this.callback(
      [...this.targets].map((target) => ({ target }) as ResizeObserverEntry),
      this as unknown as ResizeObserver,
    );
  }
}

const naturalHeight = (element: HTMLElement) => {
  const card = element.matches("[data-card-height]")
    ? element
    : element.querySelector<HTMLElement>("[data-card-height]");

  return card ? Number(card.dataset.cardHeight) : viewportHeight;
};

const flushFrames = () => {
  for (let pass = 0; frames.size > 0 && pass < 10; pass++) {
    const due = [...frames.values()];

    frames.clear();
    act(() => due.forEach((callback) => callback(pass * 16)));
  }
};

const renderCards = (heights: number[], columnCount = 2) => {
  act(() => {
    root.render(
      <Resources
        ref={resourcesRef}
        cellCount={heights.length}
        columnCount={columnCount}
        renderCell={({ rowIndex, columnIndex, style }) => {
          const index = rowIndex * columnCount + columnIndex;

          return (
            <div data-cell-index={index} style={style}>
              <div data-card-height={heights[index]} />
            </div>
          );
        }}
      />,
    );
  });
  flushFrames();
};

const cell = (index: number) =>
  container.querySelector<HTMLElement>(`[data-cell-index="${index}"]`)!;

const top = (index: number) => Number.parseFloat(cell(index).style.top);

const resize = () => {
  act(() => resizeObservers.forEach((observer) => observer.trigger()));
  flushFrames();
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  viewportWidth = 600;
  hidden = false;
  frames = new Map();
  resizeObservers = [];
  nextFrameId = 1;
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const id = nextFrameId++;

    frames.set(id, callback);

    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (hidden) return 0;

    return Number.parseFloat(this.style.width) || viewportWidth;
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (hidden) return 0;

    return Number.parseFloat(this.style.width) || viewportWidth;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (hidden) return 0;

    return Number.parseFloat(this.style.height) || naturalHeight(this);
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (hidden) return 0;

    return Number.parseFloat(this.style.height) || viewportHeight;
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  resourcesRef = React.createRef<ResourcesRef>();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("resource grid measurements", () => {
  it("settles scrollbar presence when measured rows fit but estimated rows overflow", () => {
    vi.spyOn(Grid.defaultProps, "getScrollbarSize").mockReturnValue(15);

    expect(() => renderCards([120, 120, 120, 120, 120, 120, 120, 120])).not.toThrow();
    resize();

    expect(top(6)).toBe(360);
  });

  it("restores an overflowing grid after its tab is hidden without a scrollbar update loop", () => {
    vi.spyOn(Grid.defaultProps, "getScrollbarSize").mockReturnValue(15);
    renderCards(Array(50).fill(200), 8);
    resize();

    expect(() => {
      hidden = true;
      resize();
      renderCards(Array(50).fill(220), 8);
    }).not.toThrow();

    hidden = false;
    resize();

    expect(top(8)).toBe(220);
  });

  it("moves later rows when detail content grows after the initial cards were measured", () => {
    renderCards([120, 140, 120, 120, 120, 120]);
    resize();
    expect(top(2)).toBe(140);

    // Mirrors Phase 2: the same resource cards gain their display name/tags.
    renderCards([240, 160, 120, 120, 120, 120]);
    act(() => resourcesRef.current?.measure());
    flushFrames();

    expect(top(2)).toBe(240);
    expect(top(4)).toBe(360);
  });

  it("rebuilds cached row offsets after the layout is rearranged", () => {
    renderCards([120, 140, 120, 120, 120, 120]);
    resize();
    expect(top(2)).toBe(140);

    renderCards([200, 180, 120, 120, 120, 120]);
    act(() => resourcesRef.current?.rearrange());
    flushFrames();

    expect(top(2)).toBe(200);
    expect(top(4)).toBe(320);
  });

  it("remeasures wrapped content when the container width changes", () => {
    renderCards([120, 140, 120, 120, 120, 120]);
    resize();
    expect(top(2)).toBe(140);

    viewportWidth = 400;
    // A narrower card makes its name wrap onto additional lines.
    renderCards([220, 180, 120, 120, 120, 120]);
    resize();

    expect(cell(0).style.width).toBe("200px");
    expect(top(2)).toBe(220);
  });

  it("uses the tallest new row when the column count changes", () => {
    renderCards([120, 140, 240, 120, 120, 120]);
    resize();
    expect(top(2)).toBe(140);

    renderCards([120, 140, 240, 120, 120, 120], 3);

    expect(top(3)).toBe(240);
  });

  it("restores accurate measurements after an inactive tab becomes visible", () => {
    renderCards([120, 140, 120, 120, 120, 120]);
    resize();

    hidden = true;
    resize();
    renderCards([240, 160, 120, 120, 120, 120]);
    act(() => resourcesRef.current?.measure());
    flushFrames();

    hidden = false;
    resize();

    expect(top(2)).toBe(240);
    expect(top(4)).toBe(360);
  });

  it("anchors scrollTop and preserves cached heights when rows are prepended", async () => {
    const renderKeyed = (
      items: { key: number; height: number }[],
      columnCount = 2,
      extraProps?: { scrollResetToken?: number; onScrollToTop?: () => void },
    ) => {
      act(() => {
        root.render(
          <Resources
            ref={resourcesRef}
            cellCount={items.length}
            columnCount={columnCount}
            itemKeys={items.map((item) => item.key)}
            scrollResetToken={extraProps?.scrollResetToken}
            onScrollToTop={extraProps?.onScrollToTop}
            renderCell={({ rowIndex, columnIndex, style }) => {
              const index = rowIndex * columnCount + columnIndex;
              const item = items[index];

              if (!item) return null;

              return (
                <div data-cell-index={index} data-item-key={item.key} style={style}>
                  <div data-card-height={item.height} />
                </div>
              );
            }}
          />,
        );
      });
      flushFrames();
    };

    // Page 5: 4 rows x 2 cols, 220px per row
    const page5 = Array.from({ length: 8 }, (_, i) => ({ key: 500 + i, height: 220 }));
    renderKeyed(page5);
    resize();
    expect(top(2)).toBe(220);

    // Prepend Page 4: 10 items = 5 rows x 2 cols, 240px per row
    const page4 = Array.from({ length: 10 }, (_, i) => ({ key: 400 + i, height: 240 }));
    renderKeyed([...page4, ...page5]);
    // Flush microtasks for any above-viewport row measurement compensation
    await act(async () => {
      await Promise.resolve();
    });
    flushFrames();

    const scroller = container.querySelector<HTMLElement>(".ReactVirtualized__Grid")!;
    // Page 4 total height is 5 * 240 = 1200; initial peek reveals 72px of row 4 above row 5.
    // Even if unmeasured rows above measured taller (240 vs 220 estimate), compensation keeps
    // old row 0 (item 500, index 10) anchored right at `scrollTop + 72px` (or very close).
    const firstPage5Cell = container.querySelector<HTMLElement>('[data-item-key="500"]')!;
    const page5Top = Number.parseFloat(firstPage5Cell.style.top);
    const visualTopInViewport = page5Top - scroller.scrollTop;

    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(page5Top).toBe(1200);
    expect(visualTopInViewport).toBe(72);
    // Page 5's second row (item 502) keeps its exact 220px offset from item 500
    const secondPage5Row = container.querySelector<HTMLElement>('[data-item-key="502"]')!;
    expect(Number.parseFloat(secondPage5Row.style.top) - page5Top).toBe(220);

    // Incrementing scrollResetToken (e.g. page jump) resets scrollTop back to 0
    renderKeyed(page5, 2, { scrollResetToken: 1 });
    expect(scroller.scrollTop).toBe(0);
  });

  it("triggers onScrollToTop on deliberate upward wheel at top while ignoring inertia right after scrolling up", () => {
    const onScrollToTop = vi.fn();
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    const items = Array.from({ length: 20 }, (_, i) => ({ key: 200 + i, height: 200 }));

    act(() => {
      root.render(
        <Resources
          ref={resourcesRef}
          cellCount={items.length}
          columnCount={2}
          itemKeys={items.map((item) => item.key)}
          onScrollToTop={onScrollToTop}
          renderCell={({ rowIndex, columnIndex, style }) => {
            const index = rowIndex * 2 + columnIndex;

            return (
              <div data-cell-index={index} style={style}>
                <div data-card-height={items[index].height} />
              </div>
            );
          }}
        />,
      );
    });
    flushFrames();

    const wrapper = container.firstElementChild as HTMLElement;
    const scroller = container.querySelector<HTMLElement>(".ReactVirtualized__Grid")!;

    // Already at scrollTop === 0: a single deliberate upward wheel triggers immediately.
    act(() => {
      wrapper.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -100 }));
    });
    expect(onScrollToTop).toHaveBeenCalledTimes(1);

    // Downward wheel never triggers.
    now += 400;
    act(() => {
      wrapper.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 120 }));
    });
    expect(onScrollToTop).toHaveBeenCalledTimes(1);

    // Simulate user scrolled down then flicked back to top via inertia.
    act(() => {
      scroller.scrollTop = 400;
      scroller.dispatchEvent(new Event("scroll"));
    });
    now += 20;
    act(() => {
      wrapper.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -120 }));
    });
    act(() => {
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event("scroll"));
    });

    // Continuous inertia events (< 150ms apart) at scrollTop === 0 must NOT trigger.
    for (let i = 0; i < 4; i++) {
      now += 16;
      act(() => {
        wrapper.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -80 }));
      });
    }
    expect(onScrollToTop).toHaveBeenCalledTimes(1);

    // After momentum settles (>= 150ms gap), the next deliberate upward scroll triggers.
    now += 200;
    act(() => {
      wrapper.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -80 }));
    });
    expect(onScrollToTop).toHaveBeenCalledTimes(2);
  });

  it("keeps estimated total height stable on next-page append without rolling scrollTop upward", async () => {
    const renderKeyed = (items: { key: number; height: number }[], columnCount = 2) => {
      act(() => {
        root.render(
          <Resources
            ref={resourcesRef}
            cellCount={items.length}
            columnCount={columnCount}
            itemKeys={items.map((item) => item.key)}
            renderCell={({ rowIndex, columnIndex, style }) => {
              const index = rowIndex * columnCount + columnIndex;
              const item = items[index];

              if (!item) return null;

              return (
                <div data-cell-index={index} data-item-key={item.key} style={style}>
                  <div data-card-height={item.height} />
                </div>
              );
            }}
          />,
        );
      });
      flushFrames();
    };

    // Page 1: 8 rows x 2 cols, 240px per row = 1920px total.
    const page1 = Array.from({ length: 16 }, (_, i) => ({ key: 100 + i, height: 240 }));
    renderKeyed(page1);
    resize();

    const scroller = container.querySelector<HTMLElement>(".ReactVirtualized__Grid")!;
    const inner = container.querySelector<HTMLElement>(
      ".ReactVirtualized__Grid__innerScrollContainer",
    )!;
    const heightPage1 = Number.parseFloat(inner.style.height);

    expect(heightPage1).toBe(1920);

    // Scroll down near the bottom of Page 1.
    act(() => {
      scroller.scrollTop = 1200;
      scroller.dispatchEvent(new Event("scroll"));
    });

    // Append Page 2: 8 more rows x 2 cols (varying 120px and 240px heights).
    const page2 = Array.from({ length: 16 }, (_, i) => ({
      key: 200 + i,
      height: i < 4 ? 120 : 240,
    }));
    renderKeyed([...page1, ...page2]);
    await act(async () => {
      await Promise.resolve();
    });
    flushFrames();

    const heightAfterAppend = Number.parseFloat(inner.style.height);

    // Unmeasured appended rows must use the measured row estimate (~240px), not react-virtualized's
    // 30px default, so total height grows cleanly instead of collapsing on recompute.
    expect(heightAfterAppend).toBeGreaterThanOrEqual(heightPage1 + 6 * 200);
    // Downward scrolling + append must never roll scrollTop back upward.
    expect(scroller.scrollTop).toBe(1200);
  });
});
