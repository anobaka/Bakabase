import { Entry, EntryProperty } from "./Entry";
import { IwFsType } from "@/sdk/constants";

export interface DirectoryListing {
  entries: readonly {
    relativePath: string;
    isDirectory: boolean;
    /** Display label when the source uses opaque segments for its relative paths. */
    name?: string;
    length?: number | null;
    /** Total files in this subtree, independent of how many immediate children are loaded. */
    fileCount?: number;
  }[];
  childCount: number;
}

/** Read-only entries supplied by the caller. Paths are relative keys in this one source. */
export interface ExplorerDirectorySource {
  directory: string;
  entries: DirectoryListing["entries"];
  loadChildren: (directory: string, signal: AbortSignal) => Promise<DirectoryListing>;
  onNavigate?: (directory: string) => void;
}

/** Paged sources open a directory separately when its first listing is incomplete. */
export interface ExplorerDirectoryPage extends ExplorerDirectorySource {
  onNavigate: (directory: string) => void;
}

export function pageChildren(parent: Entry, entries: DirectoryListing["entries"]) {
  return entries.map(row => new Entry({
    parent,
    name: row.name ?? row.relativePath.slice(row.relativePath.lastIndexOf("/") + 1),
    path: row.relativePath,
    type: row.isDirectory ? IwFsType.Directory : IwFsType.Unknown,
    size: row.length ?? undefined,
    fileCount: row.fileCount,
    properties: [EntryProperty.Size],
  }));
}
