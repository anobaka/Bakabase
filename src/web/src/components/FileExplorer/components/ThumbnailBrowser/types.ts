import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

import type { ExplorerEntry, ExplorerRowPresentation } from "../../entryPresentation";

export type ThumbnailEntry = ExplorerEntry;

export interface ThumbnailBrowserProps extends ExplorerRowPresentation {
  rootPath: string;
  rootLabel?: string;
  directory: string;
  directoryLabel?: string;
  entries: readonly ThumbnailEntry[];
  loadChildren: (directory: string, signal: AbortSignal) => Promise<readonly ThumbnailEntry[]>;
  /** Identity of the supplied index. A replacement invalidates cached sidebar listings. */
  listingVersion?: unknown;
  onNavigate: (directory: string, event?: MouseEvent) => void;
  onActivate?: (path: string, event?: MouseEvent) => void;
  onSelect?: (path: string, event?: MouseEvent | KeyboardEvent) => void;
  onContextMenu?: (event: MouseEvent, path: string) => void;
  selectedPaths?: readonly string[];
  renderDetails?: (entry: ThumbnailEntry) => ReactNode;
  renderFileOverlay?: (entry: ThumbnailEntry) => ReactNode;
  fileActionIcon?: ReactNode;
  singleClickActivation: boolean;
  getThumbnailUrl?: (entry: ThumbnailEntry) => string | null | undefined;
  folderThumbnails?: boolean;
  size: number;
  onSizeChange: (size: number) => void;
  maxContentHeight?: number;
  active?: boolean;
}

export const thumbnailSizes = [112, 158, 218] as const;
export const [minThumbnailSize, defaultThumbnailSize, maxThumbnailSize] = thumbnailSizes;
