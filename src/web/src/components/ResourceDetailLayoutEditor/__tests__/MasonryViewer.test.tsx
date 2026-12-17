import type { DetailLayoutConfig } from "../types";

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { MasonryViewer } from "../MasonryViewer";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("keeps editable content mounted as optional detail sections change height", () => {
  const sizes = new Map<Element, (width: number, height: number) => void>();

  class Observer {
    target?: Element;
    constructor(
      private notify: (entries: { contentRect: { width: number; height: number } }[]) => void,
    ) {}
    observe(target: Element) {
      this.target = target;
      sizes.set(target, (width, height) => this.notify([{ contentRect: { width, height } }]));
    }
    disconnect() {
      if (this.target) sizes.delete(this.target);
    }
  }

  vi.stubGlobal("ResizeObserver", Observer);

  const layout: DetailLayoutConfig = {
    gridCols: 1,
    gap: 12,
    modalHeightPercent: 85,
    modalWidthPercent: 90,
    hidden: [],
    blocks: [
      { id: "cover", colStart: 0, rowStart: 0, rowSpan: 1, colSpan: 1 },
      { id: "hierarchy", colStart: 0, rowStart: 1, rowSpan: 1, colSpan: 1 },
      { id: "properties", colStart: 0, rowStart: 2, rowSpan: 1, colSpan: 1 },
    ],
  };
  const { container, rerender } = render(
    <MasonryViewer
      config={layout}
      renderSection={(id) => (id === "hierarchy" ? null : <span>{id}</span>)}
    />,
  );
  const section = (id: string) =>
    container.querySelector<HTMLElement>(`[data-detail-section="${id}"]`)!;
  const properties = screen.getByText("properties");

  act(() => {
    sizes.get(container.firstElementChild!)!(360, 0);
    sizes.get(section("cover"))!(360, 220);
    sizes.get(section("hierarchy"))!(360, 0);
    sizes.get(section("properties"))!(360, 80);
  });
  expect(section("properties")).toContainElement(properties);
  expect(section("properties")).toHaveStyle({ top: "232px" });
  expect(container.firstElementChild).toHaveStyle({ height: "312px" });

  rerender(<MasonryViewer config={layout} renderSection={(id) => <span>{id}</span>} />);
  act(() => sizes.get(section("hierarchy"))!(360, 64));
  expect(screen.getByText("properties")).toBe(properties);
  expect(section("properties")).toHaveStyle({ top: "308px" });
  expect(container.firstElementChild).toHaveStyle({ height: "388px" });
});
