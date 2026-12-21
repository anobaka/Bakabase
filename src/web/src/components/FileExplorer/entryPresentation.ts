import type { DragEventHandler, ReactNode } from "react";
import type { BadgeCornerState } from "@/components/PendingBadgeCorner";

/** Display identity supplied by either the filesystem adapter or a virtual source. */
export interface ExplorerEntry {
  path: string;
  name: string;
  isDirectory: boolean;
  fileCount?: number;
}

export interface ExplorerBadge {
  /** A preview that has not been saved yet. */
  pending?: boolean;
  /** A saved badge's own active or failed status, including its accessible description. */
  syncStatus?: { state: Exclude<BadgeCornerState, "planned">; label: string };
  id: string | number;
  label: string;
  tone?: "default" | "primary" | "secondary" | "success" | "warning" | "danger";
  title?: string;
  onPress?: () => void;
  onDragStart?: DragEventHandler<HTMLElement>;
  onDragEnd?: DragEventHandler<HTMLElement>;
}

export interface ExplorerInspectorContext {
  directory?: ExplorerEntry;
  selectedEntries: readonly ExplorerEntry[];
}

export type ExplorerEntryDropProps = {
  onDragEnter?: DragEventHandler<HTMLElement>;
  onDragLeave?: DragEventHandler<HTMLElement>;
  onDragOver?: DragEventHandler<HTMLElement>;
  onDrop?: DragEventHandler<HTMLElement>;
};

export interface ExplorerPresentation {
  /** Size expanded directories to the available tree viewport instead of a fixed limit. */
  fitExpandedFolders?: boolean;
  getEntryBadges?: (entry: ExplorerEntry) => readonly ExplorerBadge[];
  /** Return the localized status for a temporary preview match. */
  getEntryHighlight?: (entry: ExplorerEntry) => string | undefined;
  /** Accept a drag by preventing its default action. All payloads are owned by the caller. */
  getEntryDropProps?: (entry: ExplorerEntry) => ExplorerEntryDropProps | undefined;
  renderInspector?: (context: ExplorerInspectorContext) => ReactNode;
  inspectorLabel?: string;
  /** Carry the host's appearance into the narrow inspector, which portals outside the page. */
  inspectorModalProps?: {
    className?: string;
    [attribute: `data-${string}`]: string | undefined;
  };
}

export type ExplorerRowPresentation = Pick<ExplorerPresentation, "getEntryBadges" | "getEntryHighlight" | "getEntryDropProps"> & {
  onInspectEntry?: (entry: ExplorerEntry) => void;
};

/** Capture-phase and native row listeners run before a badge can stop propagation. */
export function isExplorerBadgeTarget(target: EventTarget | null) {
  return target instanceof Element && !!target.closest("[data-explorer-badges]");
}

/** Dragover runs repeatedly. The transient target outline is independent of React selection. */
export function entryDropHandlers(props?: ExplorerEntryDropProps): ExplorerEntryDropProps | undefined {
  if (!props) return;
  return {
    onDragEnter: props.onDragEnter,
    onDragOver: event => {
      props.onDragOver?.(event);
      event.currentTarget.toggleAttribute("data-drop-target", event.defaultPrevented);
    },
    onDragLeave: event => {
      props.onDragLeave?.(event);
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
        event.currentTarget.removeAttribute("data-drop-target");
    },
    onDrop: event => {
      event.currentTarget.removeAttribute("data-drop-target");
      props.onDrop?.(event);
    },
  };
}
