import type { FocusEvent, PointerEvent } from "react";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

const hoverDelay = 150;
const heightLimit = 216;

type Field = "name" | "tags";
type Expansion = { field: Field | "both"; width: number; height: number };

// The grid, drawers and the window can all clip a card. Only inspect the
// ancestors of the one caption that is actually expanding.
function placePanel(anchor: HTMLElement, panel: HTMLElement) {
  let top = 0;
  let bottom = window.innerHeight;

  for (let parent = anchor.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);

    if (!overflowY || overflowY === "visible") continue;
    const start = parent.getBoundingClientRect().top + parent.clientTop;

    top = Math.max(top, start);
    bottom = Math.min(bottom, start + parent.clientHeight);
  }

  const box = anchor.getBoundingClientRect();
  const below = bottom - box.top;
  const above = box.bottom - top;
  const limit = Math.min(Math.max(heightLimit, box.height), Math.max(above, below), bottom - top);

  panel.style.maxHeight = `${Math.max(0, limit)}px`;
  const height = panel.getBoundingClientRect().height;
  const upwards = height > below && above > below;
  const start = upwards ? box.bottom - height : box.top;

  const offset = Math.max(top, Math.min(bottom - height, start)) - box.top;

  panel.toggleAttribute("data-above", offset < 0);
  panel.style.top = `${offset}px`;
}

/** Keep the selectable text and link nodes mounted. Only the original, clamped
 * footprint participates in grid measurement while the panel is open. */
export function useCaptionExpansion(inline: boolean) {
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const [expanded, setExpanded] = useState<Expansion>();

  const cancel = useCallback(() => clearTimeout(timer.current), []);
  const close = useCallback(() => {
    cancel();
    setExpanded(undefined);
  }, [cancel]);

  useLayoutEffect(() => cancel, [cancel]);

  useLayoutEffect(() => {
    const root = anchor.current;
    const content = panel.current;

    if (!expanded || !root || !content) return;
    placePanel(root, content);

    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    const onScroll = (event: Event) => {
      // Scrolling a tall caption must not dismiss it.
      if (event.target instanceof Node && event.target.contains(root)) close();
    };
    const onOutsidePress = (event: Event) => {
      if (event.target instanceof Node && !root.contains(event.target)) close();
    };
    const observer = new ResizeObserver(() => {
      if (root.getBoundingClientRect().width !== expanded.width) close();
    });
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };

    observer.observe(root);
    document.addEventListener("keydown", onEscape, options);
    document.addEventListener("scroll", onScroll, options);
    document.addEventListener("pointerdown", onOutsidePress, options);
    document.addEventListener("pointerup", onOutsidePress, options);
    window.addEventListener("resize", close, { signal: controller.signal });
    window.addEventListener("blur", close, { signal: controller.signal });

    return () => {
      controller.abort();
      observer.disconnect();
      content.removeAttribute("data-above");
      content.style.removeProperty("top");
      content.style.removeProperty("max-height");
    };
  }, [expanded, close]);

  function open(row: HTMLElement, field: Field) {
    const root = anchor.current;

    if (!root?.contains(row) || root.closest("[data-selection-mode]")) return;
    if (expanded && (expanded.field === field || expanded.field === "both")) return;
    if (row.scrollHeight <= row.clientHeight && row.scrollWidth <= row.clientWidth) return;

    const { width, height } = root.getBoundingClientRect();

    setExpanded({ field: expanded ? "both" : field, width, height });
  }

  function fieldProps(field: Field) {
    return {
      "data-expanded": expanded?.field === field || expanded?.field === "both" || undefined,
      onPointerEnter(event: PointerEvent<HTMLDivElement>) {
        if (event.pointerType === "touch" || event.buttons) return;
        const row = event.currentTarget;

        cancel();
        timer.current = setTimeout(() => open(row, field), hoverDelay);
      },
      onPointerLeave: cancel,
      onPointerDown: cancel,
      onPointerUp(event: PointerEvent<HTMLDivElement>) {
        if (event.pointerType === "touch") open(event.currentTarget, field);
      },
      onFocusCapture(event: FocusEvent<HTMLDivElement>) {
        cancel();
        if (event.target.matches(":focus-visible")) open(event.currentTarget, field);
      },
    };
  }

  return {
    anchorProps: {
      ref: anchor,
      "data-open": expanded?.field,
      style: expanded && { height: expanded.height, width: inline ? expanded.width : undefined },
      onPointerLeave(event: PointerEvent<HTMLDivElement>) {
        if (event.pointerType !== "touch" && !event.buttons) close();
      },
      onBlurCapture(event: FocusEvent<HTMLDivElement>) {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      },
      onContextMenu: close,
    },
    panelRef: panel,
    fieldProps,
  };
}
