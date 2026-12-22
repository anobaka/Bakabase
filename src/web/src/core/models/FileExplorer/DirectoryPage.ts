import { Entry, EntryProperty } from "./Entry";
import { IwFsType } from "@/sdk/constants";

export interface DirectoryListingEntry {
  relativePath: string;
  isDirectory: boolean;
  /** Display label when the source uses opaque segments for its relative paths. */
  name?: string;
  length?: number | null;
  fileCount?: number;
  /** Indexed sources can supply children up front, including unavailable paths. */
  children?: readonly DirectoryListingEntry[];
  expanded?: boolean;
}

export interface DirectoryListing {
  entries: readonly DirectoryListingEntry[];
  childCount: number;
}

/** Read-only entries supplied by the caller. Paths are relative keys in this one source. */
export interface ExplorerDirectorySource {
  directory: string;
  /** Human-readable names when keys are opaque. */
  directoryLabel?: string;
  rootLabel?: string;
  /** Indexed catalogs may search full paths and rule names across the tree. */
  search?: { label: string; onChange: (keyword: string) => void };
  parentDirectory?: string;
  entries: DirectoryListing["entries"];
  loadChildren: (directory: string, signal: AbortSignal) => Promise<DirectoryListing>;
  onNavigate?: (directory: string) => void;
}

/** Paged sources open a directory separately when its first listing is incomplete. */
export interface ExplorerDirectoryPage extends ExplorerDirectorySource {
  onNavigate: (directory: string) => void;
}

export function pageChildren(parent: Entry, entries: DirectoryListing["entries"], previous?: Readonly<Record<string, Entry>>): Entry[] {
  return entries.map(row => {
    const entry = new Entry({
      parent,
      name: row.name ?? row.relativePath.slice(row.relativePath.lastIndexOf("/") + 1),
      path: row.relativePath,
      type: row.isDirectory ? IwFsType.Directory : IwFsType.Unknown,
      size: row.length ?? undefined,
      fileCount: row.fileCount,
      properties: [EntryProperty.Size],
    });
    if (row.children) {
      entry.children = pageChildren(entry, row.children, previous);
      entry.expanded = previous?.[entry.path]?.expanded ?? row.expanded ?? false;
      entry.expireFilteredChildren();
    }
    return entry;
  });
}
