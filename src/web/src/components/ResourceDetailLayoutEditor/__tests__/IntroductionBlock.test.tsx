import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ResourceDetailLayoutEditor } from "..";
import { IntroductionBlock } from "../IntroductionBlock";
import { IntroductionSettings } from "../IntroductionSettings";
import { MasonryViewer } from "../MasonryViewer";
import { HERO_LAYOUT } from "../defaultLayout";

const measure = new Map<Element, (width: number, height: number) => void>();

beforeEach(() => {
  class Observer {
    target?: HTMLElement;
    constructor(
      private notify: (entries: { contentRect: { width: number; height: number } }[]) => void,
    ) {}
    observe(target: HTMLElement) {
      this.target = target;
      measure.set(target, (width, height) => {
        Object.defineProperty(target, "offsetHeight", { configurable: true, value: height });
        this.notify([{ contentRect: { width, height } }]);
      });
    }
    unobserve(target: HTMLElement) {
      measure.delete(target);
    }
    disconnect() {
      if (this.target) measure.delete(this.target);
    }
  }

  vi.stubGlobal("ResizeObserver", Observer);
});

afterEach(() => {
  cleanup();
  measure.clear();
  vi.unstubAllGlobals();
});

it("measures rich content against the real grid and leaves the details action independent", () => {
  const open = vi.fn();
  const layout = {
    ...HERO_LAYOUT,
    gridCols: 4,
    gap: 12,
    blocks: HERO_LAYOUT.blocks.filter((b) => ["introduction", "properties"].includes(b.id)),
  };

  const { container } = render(
    <MasonryViewer
      config={layout}
      renderSection={(id, _, height) =>
        id === "introduction" ? (
          <IntroductionBlock gridHeight={height} onOpen={open}>
            <p>Summary</p>
          </IntroductionBlock>
        ) : (
          <p>Properties</p>
        )
      }
    />,
  );
  const body = screen.getByText("Summary").closest(".bk-intro-body")!;
  const frame = body.closest(".bk-intro-card")!;
  const section = frame.parentElement!;
  const properties = screen.getByText("Properties").parentElement!;
  const button = () => screen.queryByRole("button", { name: "resource.detailLayout.intro.expand" });

  // Four columns with 12px gaps at 420px give 96px cells. Two rows span 204px.
  act(() => measure.get(container.firstElementChild!)!(420, 0));
  act(() => measure.get(body)!(420, 204));
  expect(button()).toBeNull();
  // An image loaded after the first paint increases the natural height.
  act(() => measure.get(body)!(420, 310));
  expect(frame).toHaveStyle({ height: "204px" });
  expect(frame).toHaveAttribute("data-folded");
  expect(screen.getByText("Summary").parentElement).toHaveAttribute("inert");
  act(() => measure.get(section)!(420, 204));
  expect(properties).toHaveStyle({ top: "216px" });
  fireEvent.click(button()!);
  expect(open).not.toHaveBeenCalled();
  expect(frame).not.toHaveAttribute("data-folded");
  expect(screen.getByText("Summary").parentElement).not.toHaveAttribute("inert");
  act(() => measure.get(section)!(420, 350));
  expect(properties).toHaveStyle({ top: "362px" });
  const collapse = screen.getByRole("button", { name: "resource.detailLayout.intro.collapse" });

  expect(collapse).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(collapse);
  expect(button()).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(screen.getByRole("button", { name: "common.label.introduction" }));
  expect(open).toHaveBeenCalledTimes(1);
  // A wider viewport fits the same content without a toggle.
  act(() => measure.get(container.firstElementChild!)!(700, 0));
  expect(button()).toBeNull();
  expect(frame).not.toHaveAttribute("data-folded");
});

it("keeps narrow changes scoped to the introduction when editing both breakpoints", () => {
  const changed = vi.fn();

  render(
    <ResourceDetailLayoutEditor
      defaultValue={HERO_LAYOUT}
      renderSection={() => null}
      onChange={changed}
    />,
  );
  const toggle = () => screen.getByRole("checkbox", { name: "resource.detailLayout.intro.auto" });

  fireEvent.click(toggle());
  expect(toggle()).toBeChecked();
  fireEvent.click(screen.getByRole("tab", { name: /breakpoint.compact/ }));
  expect(toggle()).toBeChecked();
  fireEvent.click(toggle());
  expect(toggle()).not.toBeChecked();
  expect(changed.mock.lastCall![0].compact).toMatchObject({
    overriddenSections: ["introduction"],
    blocks: [{ id: "introduction", autoExpand: false }],
  });
  fireEvent.click(screen.getByRole("tab", { name: /breakpoint.wide/ }));
  expect(toggle()).toBeChecked();
});

it("previews the selected setting, disables grid sizing in full mode and keeps both choices visible", () => {
  const block = HERO_LAYOUT.blocks.find((item) => item.id === "introduction")!;
  const onChange = vi.fn();
  const view = render(<IntroductionSettings block={block} onChange={onChange} />);
  const byName = (key: string) =>
    screen.getByRole("button", { name: `resource.detailLayout.intro.${key}` });
  const body = screen.getByText("resource.detailLayout.intro.sample").closest(".bk-intro-body")!;

  act(() => measure.get(body)!(400, 250));
  expect(byName("expand")).toBeVisible();
  expect(byName("grid")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(byName("increase"));
  expect(onChange).toHaveBeenLastCalledWith({ ...block, rowSpan: 3 });
  fireEvent.click(screen.getByRole("checkbox"));
  expect(onChange).toHaveBeenLastCalledWith({ ...block, autoExpand: true });
  view.rerender(
    <IntroductionSettings block={{ ...block, autoExpand: true }} onChange={onChange} />,
  );
  expect(screen.getByRole("checkbox")).toBeChecked();
  expect(byName("full")).toHaveAttribute("aria-pressed", "true");
  expect(byName("increase")).toBeDisabled();
  expect(screen.queryByText("resource.detailLayout.intro.expand")).toBeNull();
  expect(screen.queryByText("resource.detailLayout.intro.collapse")).toBeNull();
  fireEvent.click(byName("grid"));
  expect(onChange).toHaveBeenLastCalledWith({ ...block, autoExpand: false });
});
