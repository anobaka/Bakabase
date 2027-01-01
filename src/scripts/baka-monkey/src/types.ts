import type { ReactNode } from 'react';

export interface ContentInfo {
  id: string | null;
  /** Original site publication/update time; unknown stays null, never the visit time. */
  updateTime: Date | null;
}

export interface ContentStatus {
  isViewed: boolean;
  hasUpdate: boolean;
  viewedAt: Date | null;
  updatedAt: Date | null;
}

// ---------------------------------------------------------------------------
// Action adapters – site-specific logic that shared action components need
// ---------------------------------------------------------------------------

/** Adapter for the "parse post" action (e.g. extract download info via AI). */
export interface ParseTaskAdapter {
  /** PostParserSource enum value identifying this site on the backend. */
  source: number;
  /** PostParseTarget values to request. Defaults to `[1]` (DownloadInfo). */
  targets?: number[];
  /** Extract the canonical post URL from a content element. */
  extractPostUrl: (element: HTMLElement) => string;
}

/** Adapter for the site-specific download action. */
export interface DownloadTaskAdapter {
  /** ThirdPartyId enum value identifying this site on the backend. */
  thirdPartyId: number;
  /**
   * Extract the downloadable URL from a content element.
   * This value is also used as the lookup key against the download history
   * (it must equal the download task `Key` stored on the backend).
   */
  extractUrl: (element: HTMLElement) => string;
  /** Call the site-specific backend API to create a download task. */
  createTask: (url: string) => Promise<void>;
}

/**
 * What the backend knows about one download key: whether it sits in the download
 * list right now (`taskIds`), and whether it was ever downloaded (`downloadedAt`).
 * Returned by `POST /download-task/keys/query`.
 */
export interface DownloadTaskState {
  /** Ids of the tasks currently in the download list; empty when not queued. */
  taskIds: number[];
  /** `DownloadTaskDbModelStatus` of the most active task, null when there is none. */
  status: number | null;
  /** ISO timestamp of the last add/completion, null when never downloaded. */
  downloadedAt: string | null;
}

// ---------------------------------------------------------------------------
// Cover overlay ("big action button")
// ---------------------------------------------------------------------------

/**
 * Turns an item's cover into one large action button: hovering it reveals a layer
 * that runs the site's primary action (download / parse) on click. Opt-in per site
 * via the settings panel, because it takes over the cover's own click target.
 */
export interface CoverOverlayConfig {
  /**
   * Locate the element the overlay should cover — the tightest box around the
   * item's thumbnail. Return null when the item has no cover (list/minimal views).
   */
  findCover: (element: HTMLElement) => HTMLElement | null;
  /** Localized name of the toggle in the settings panel. */
  label: () => string;
  /** Localized explanation shown under the toggle. */
  description: () => string;
}

// ---------------------------------------------------------------------------
// SiteConfig
// ---------------------------------------------------------------------------

export interface PreferenceSelectors {
  title: string[];
  uploader: string[];
  cover?: string[];
  tags?: string;
  ignoredUploader?: string;
}

export interface NumericSiteSetting {
  endpoint: string;
  field: string;
  defaultValue: number;
  labels: Record<'zh' | 'en', { title: string; name: string; description: string; saved: string }>;
}

export interface SiteConfig {
  displayName?: string;
  preferenceSelectors?: PreferenceSelectors;
  numericSetting?: NumericSiteSetting;
  key: string;
  domains: string[];
  extractFilter: (url: string) => string | null;
  findContents: (doc: Document) => HTMLElement[];
  extractContentInfo: (element: HTMLElement) => ContentInfo;
  /** Some sites expose the original publication date without a time of day. */
  contentTimePrecision?: 'day' | 'minute';
  /** Enables the publication-date browsing history chart & boundary indicators (default: true). */
  supportsBrowsingHistory?: boolean;
  onMarkViewed: (markVisibleFn: () => void) => void;

  /**
   * Optional: render fully custom marker UI.
   * When omitted, App.tsx auto-renders shared action buttons + ContentTrackerBadge
   * based on the adapters declared below.
   */
  renderMarker?: (element: HTMLElement, status: ContentStatus) => ReactNode;
  /** Create the DOM container for the React portal inside a content element. */
  createContainer: (element: HTMLElement) => HTMLElement;

  // -- Action adapters (declare to enable the corresponding shared button) --
  parseTask?: ParseTaskAdapter;
  downloadTask?: DownloadTaskAdapter;

  /**
   * Declare to offer the "big action button" overlay on this site. The overlay runs
   * the download action when `downloadTask` is declared, otherwise the parse action.
   */
  coverOverlay?: CoverOverlayConfig;
}
