import type { ExplorerDirectorySource } from "@/core/models/FileExplorer/DirectoryPage";
import type { ThumbnailEntry } from "./components/ThumbnailBrowser";
import { Entry } from "@/core/models/FileExplorer/Entry";
import RootEntry from "@/core/models/FileExplorer/RootEntry";
import BApi from "@/sdk/BApi";

export function thumbnailEntry(entry: Entry): ThumbnailEntry {
  return { path: entry.path, name: entry.name, isDirectory: entry.isDirectoryOrDrive, fileCount: entry.fileCount };
}

/** Sidebar branches are loaded independently, without changing the host working directory or watcher. */
export async function thumbnailChildren(
  path: string, signal: AbortSignal, current: RootEntry, anchor: RootEntry | undefined, source?: ExplorerDirectorySource,
): Promise<readonly ThumbnailEntry[]> {
  if (source) {
    const { entries } = await source.loadChildren(path, signal);
    return entries.map(row => ({
      path: row.relativePath, name: row.name ?? row.relativePath.slice(row.relativePath.lastIndexOf("/") + 1),
      isDirectory: row.isDirectory, fileCount: row.fileCount,
    }));
  }
  // A multi-root picker's passive groups contain only the host's declared roots.
  const group = anchor && (path === (anchor.path ?? "") ? anchor : anchor.nodeMap[path]);
  if (group?.children && (!anchor?.path && group.isRoot || group.passive))
    return group.filteredChildren.map(thumbnailEntry);

  const response = await BApi.file.getChildrenIwFsInfo({ root: path || undefined, showHiddenFiles: current.showHiddenFiles },
    { signal, showErrorToast: false });
  if (response.code || !response.data) throw new Error(response.message);
  const branch = new RootEntry(path, current.showHiddenFiles, false);
  branch.children = (response.data.entries ?? []).map(row => new Entry({
    ...row, parent: branch, properties: [],
  } as Partial<Entry>));
  branch.patchFilter(current.filter);
  return branch.filteredChildren.map(thumbnailEntry);
}
