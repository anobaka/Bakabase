import type { Resource } from "@/core/models/Resource";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import ResourceDisplayNameAndTags from "./ResourceDisplayNameAndTags";

import { PropertyPool, PropertyType, ResourceStatus, StandardValueType } from "@/sdk/constants";

let uiResourceOptions: {
  displayProperties?: { pool: PropertyPool; id: number }[];
  hideCaptionTags?: boolean;
} = {};

vi.mock("@/components/bakaui", async () => ({
  Link: (await import("@/components/bakaui/components/Link")).default,
}));
vi.mock("@/features/management/resourceContext", () => ({
  useResourceOwner: () => undefined,
}));
vi.mock("@/features/management/useOwnerResourceDisplayOptions", () => ({
  useOwnerResourceDisplayOptions: () => ({}),
}));
vi.mock("@/stores/options", () => ({
  useUiOptionsStore: (selector: (state: any) => any) =>
    selector({ data: { resource: uiResourceOptions } }),
  useResourceOptionsStore: () => undefined,
}));

const tag = { group: "Genre", name: "Fantasy" };
const resource: Resource = {
  id: 15,
  displayName: "Blue Whale Station",
  mediaLibraryId: 1,
  status: ResourceStatus.Active,
  hasLocalPath: true,
  hasChildren: false,
  isFile: true,
  pinned: false,
  tags: [],
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  fileCreatedAt: "2026-01-01",
  fileModifiedAt: "2026-01-01",
  properties: {
    [PropertyPool.Custom]: {
      12: {
        order: 0,
        type: PropertyType.Tags,
        dbValueType: StandardValueType.ListString,
        bizValueType: StandardValueType.ListTag,
        values: [{ scope: 0, bizValue: [tag] }],
      },
    },
  },
};

function mount(inline = false) {
  const onTagClick = vi.fn();
  const view = render(
    <div data-testid="scroller" style={{ overflowY: "auto" }}>
      <ResourceDisplayNameAndTags
        fallbackResource={resource}
        highContrastBackground={inline}
        onTagClick={onTagClick}
      />
    </div>,
  );
  const root = view.container.querySelector<HTMLElement>(".resource-caption")!;
  const panel = view.container.querySelector<HTMLElement>(".resource-caption-panel")!;
  const scroller = screen.getByTestId("scroller");
  const name = screen.getByText(resource.displayName!);
  const link = screen.getByText("#Genre:Fantasy");
  const tags = link.parentElement!;

  Object.defineProperty(scroller, "clientHeight", { value: 380 });
  vi.spyOn(root, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 60, 142.5, 72));
  vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 60, 142.5, 164));

  return { root, panel, name, tags, link, onTagClick, scroller, unmount: view.unmount };
}

function truncate(row: HTMLElement) {
  Object.defineProperties(row, {
    clientHeight: { value: 36 },
    scrollHeight: { value: 108 },
  });
}

const wait = (ms = 150) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(() => {
  uiResourceOptions = {};
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

it("does not open for fitting text, quick passes or presses starting a selection", () => {
  const { name, root, tags } = mount();

  truncate(tags);
  fireEvent.pointerEnter(name);
  wait();
  expect(root).not.toHaveAttribute("data-open");
  fireEvent.pointerEnter(tags);
  wait(149);
  fireEvent.pointerLeave(tags);
  wait(1);
  expect(root).not.toHaveAttribute("data-open");
  fireEvent.pointerEnter(tags);
  fireEvent.pointerDown(tags);
  wait();
  expect(root).not.toHaveAttribute("data-open");
});

it("preserves the footprint and existing nodes until Escape or pointer exit", () => {
  const { name, root, panel } = mount();

  truncate(name);
  fireEvent.pointerEnter(name);
  wait(149);
  expect(root).not.toHaveAttribute("data-open");
  wait(1);
  expect(root).toHaveStyle({ height: "72px" });
  expect(panel).toHaveStyle({ top: "0px", maxHeight: "216px" });
  expect(name).toHaveAttribute("data-expanded");
  expect(screen.getByText(resource.displayName!)).toBe(name);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(root.style.height).toBe("");
  expect(panel.style.maxHeight).toBe("");
  fireEvent.pointerEnter(name);
  wait();
  fireEvent.pointerLeave(root);
  expect(root).not.toHaveAttribute("data-open");
});

it("keeps a truncated title clamped when opening tags and forwards the original tag action", () => {
  const { name, tags, link, onTagClick, root } = mount(true);

  truncate(name);
  truncate(tags);
  fireEvent.pointerEnter(tags);
  wait();
  expect(root).toHaveStyle({ width: "142.5px", height: "72px" });
  expect(name).not.toHaveAttribute("data-expanded");
  expect(tags).toHaveAttribute("data-expanded");
  fireEvent.click(link);
  expect(onTagClick).toHaveBeenCalledWith(12, expect.objectContaining(tag));
});

it("opens upward inside the scroll area and allows scrolling only the caption", () => {
  const { name, root, panel, scroller } = mount();

  truncate(name);
  vi.mocked(root.getBoundingClientRect).mockReturnValue(new DOMRect(0, 285, 142.5, 72));
  fireEvent.pointerEnter(name);
  wait();
  expect(panel).toHaveStyle({ top: "-92px" });
  fireEvent.scroll(panel);
  expect(root).toHaveAttribute("data-open");
  fireEvent.scroll(scroller);
  expect(root).not.toHaveAttribute("data-open");
});

it("does not open over multi-selection or leave a panel behind on resize", () => {
  const { name, root, scroller } = mount();

  truncate(name);
  scroller.setAttribute("data-selection-mode", "true");
  fireEvent.pointerEnter(name);
  wait();
  expect(root).not.toHaveAttribute("data-open");
  scroller.removeAttribute("data-selection-mode");
  fireEvent.pointerEnter(name);
  wait();
  expect(root).toHaveAttribute("data-open");
  fireEvent.resize(window);
  expect(root).not.toHaveAttribute("data-open");
});

it("lets a keyboard user reach hidden tags without waiting for a hover", async () => {
  const { tags, link, root } = mount();

  truncate(tags);
  vi.useRealTimers();
  const user = userEvent.setup();
  // jsdom updates :focus-visible on Tab keyup, after the focus event.
  const matches = link.matches.bind(link);

  vi.spyOn(link, "matches").mockImplementation(
    (selector) => selector === ":focus-visible" || matches(selector),
  );
  await user.tab();
  expect(link).toHaveFocus();
  expect(tags).toHaveAttribute("data-expanded");
  await user.tab({ shift: true });
  expect(root).not.toHaveAttribute("data-open");
});

it("cancels the delayed measurement when the grid recycles a card", () => {
  const { name, root, unmount } = mount();

  truncate(name);
  fireEvent.pointerEnter(name);
  unmount();
  wait();
  expect(root.getBoundingClientRect).not.toHaveBeenCalled();
});

it("controls caption tags with hideCaptionTags independently of cover displayProperties", () => {
  uiResourceOptions = { displayProperties: [], hideCaptionTags: false };
  const first = render(<ResourceDisplayNameAndTags fallbackResource={resource} />);

  expect(screen.getByText("#Genre:Fantasy")).toBeInTheDocument();
  expect(screen.getByText("#Genre:Fantasy").closest(".resource-caption-tags")).toBeInTheDocument();
  first.unmount();

  uiResourceOptions = {
    displayProperties: [{ pool: PropertyPool.Custom, id: 12 }],
    hideCaptionTags: true,
  };
  render(<ResourceDisplayNameAndTags fallbackResource={resource} />);

  expect(screen.getByText(resource.displayName!)).toBeInTheDocument();
  expect(screen.queryByText("#Genre:Fantasy")).not.toBeInTheDocument();
});
