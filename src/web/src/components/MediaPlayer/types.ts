import type { BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry } from "@/sdk/Api";
import type { MediaType } from "@/sdk/constants";

// Separator used for paths inside compressed files (matches backend InternalOptions.CompressedFileRootSeparator)
export const COMPRESSED_FILE_ROOT_SEPARATOR = "!";

export interface MediaPlayerEntry
  extends BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry {
  // The full path to use for playing this file (includes compressed file path with separator if inside an archive)
  playPath?: string;
  /** Owner-bound delivery URL. Omitted for ordinary files on the current server. */
  mediaUrl?: string;
  /** Null disables thumbnails when the owner does not expose a thumbnail route. */
  thumbnailUrl?: string | null;
}

/** A result of rendering delivered bytes, not a codec prediction based on a suffix. */
export type MediaPreviewState = "unknown" | "loading" | "ready" | "failed" | "unavailable";
export type MediaBrowseScope = "resource" | "configured";

export interface MediaPlayerProps extends React.HTMLAttributes<HTMLElement> {
  defaultActiveIndex?: number;
  entries: MediaPlayerEntry[];
  interval?: number;
  autoPlay?: boolean;
  /** Omitted for callers opening arbitrary selections rather than an entire resource. */
  resourceScope?: boolean;
  initialScope?: MediaBrowseScope;
  configuredPaths?: string[];
  /**
   * Optional background directory expansion so callers can open the viewer immediately with
   * known initial files while the full folder listing loads without blocking first paint.
   */
  expandDirectoryPath?: string;
  /** Optional resource id used to resolve configured playable paths in parallel with directory expansion. */
  expandConfiguredResourceId?: number;
  /** Preferred file path to keep active once background expansion merges the full file list. */
  initialSelectedPath?: string;
  /** Switch into lightbox presentation automatically if the resolved first entry is an image. */
  autoLightboxForImage?: boolean;
  /** Supplied by the resource action owner, which knows the viewing device's launch capability. */
  onOpenAlternative?: (filePath: string) => void | Promise<void>;
  canOpenAlternative?: (filePath: string) => boolean;
  /** Contextual resource actions remain available even when these bytes cannot be previewed. */
  renderFooterExtra?: (filePath: string) => React.ReactNode;
  renderOperations?: (
    filePath: string,
    mediaType: MediaType,
    playing: boolean,
    reactPlayer: any,
    image: HTMLImageElement | null,
  ) => any;
}

export interface MediaPlayerRef {
  gotoPrevEntry: () => void;
  gotoNextEntry: () => void;
}
