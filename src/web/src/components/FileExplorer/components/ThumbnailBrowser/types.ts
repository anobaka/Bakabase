import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

export interface ThumbnailEntry {
  path: string;
  name: string;
  isDirectory: boolean;
  fileCount?: number;
}

export interface ThumbnailBrowserProps {
  rootPath: string;
  rootLabel?: string;
  directory: string;
  directoryLabel?: string;
  entries: readonly ThumbnailEntry[];
  loadChildren: (directory: string, signal: AbortSignal) => Promise<readonly ThumbnailEntry[]>;
  onNavigate: (directory: string, event?: MouseEvent) => void;
  onActivate?: (path: string, event?: MouseEvent) => void;
  onSelect?: (path: string, event?: MouseEvent | KeyboardEvent) => void;
  onContextMenu?: (event: MouseEvent, path: string) => void;
  selectedPaths?: readonly string[];
  renderDetails?: (entry: ThumbnailEntry) => ReactNode;
  singleClickActivation: boolean;
  getThumbnailUrl?: (entry: ThumbnailEntry) => string | null | undefined;
  size: number;
  onSizeChange: (size: number) => void;
  maxContentHeight?: number;
  active?: boolean;
}

export const thumbnailSizes = [112, 158, 218] as const;
export const [minThumbnailSize, defaultThumbnailSize, maxThumbnailSize] = thumbnailSizes;
