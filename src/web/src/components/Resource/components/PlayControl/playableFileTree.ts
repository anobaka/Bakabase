import type { DirectoryListing } from "@/core/models/FileExplorer/DirectoryPage";
import type { PlayableItem } from "@/core/models/Resource";

import { pathMediaType } from "./playbackPolicy";

import { MediaType } from "@/sdk/constants";

type Row = DirectoryListing["entries"][number];
type Folder = { row: Row & { fileCount: number }; children: Row[] };

function pathParts(path: string, base?: string[]): string[] {
  const normalized =
    path.startsWith("/") && !path.startsWith("//") ? path : path.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  let root: string;
  if (normalized.startsWith("//")) {
    root = `\\\\${parts.splice(0, 2).join("\\")}`;
  } else if (/^[a-z]:(?:\/|$)/i.test(normalized)) {
    root = parts.shift()!.toUpperCase();
  } else if (normalized.startsWith("/")) {
    root = "/";
  } else {
    return [...(base ?? ["."]), ...parts];
  }

  const full = [root, ...parts];
  // The known Windows resource directory can arrive with a different spelling
  // from discovery. Only canonicalize that prefix, preserving each child's name.
  if (
    base &&
    root !== "/" &&
    full.length > base.length &&
    base.every((part, i) => part.toLowerCase() === full[i]!.toLowerCase())
  ) {
    return [...base, ...full.slice(base.length)];
  }
  return full;
}

/**
 * Skip the single directory chain shared by all candidates. Leaves retain the
 * discovered playback item, including its original host separators and casing.
 */
export function buildPlayableFileTree(items: readonly PlayableItem[], resourceDirectory?: string) {
  const base = resourceDirectory ? pathParts(resourceDirectory) : undefined;
  const candidates = items
    .map((item) => ({ item, parts: pathParts(item.key, base) }))
    .filter(({ parts }) => parts.length > 1);
  const first = candidates[0]?.parts ?? [];
  let commonDepth = Math.max(0, first.length - 1);
  for (const { parts } of candidates) {
    commonDepth = Math.min(commonDepth, parts.length - 1);
    for (let i = 0; i < commonDepth; i++) {
      if (parts[i] !== first[i]) {
        commonDepth = i;
        break;
      }
    }
  }

  const directories = new Map<string, Folder>();
  const root: Row[] = [];
  const itemsByPath = new Map<string, PlayableItem>();
  const thumbnailPaths = new Map<string, string>();
  for (const { item, parts } of candidates) {
    const names = parts.slice(commonDepth);
    // For multiple roots, keep each volume/share as one visible folder.
    const keys = commonDepth === 0 ? [encodeURIComponent(names[0]!), ...names.slice(1)] : names;
    const relativePath = keys.join("/");
    if (itemsByPath.has(relativePath)) continue;
    itemsByPath.set(relativePath, item);
    const isImage = pathMediaType(item.key) === MediaType.Image;
    if (isImage) thumbnailPaths.set(relativePath, item.key);
    let children = root;
    let directory = "";
    for (let i = 0; i < keys.length - 1; i++) {
      directory = directory ? `${directory}/${keys[i]}` : keys[i]!;
      let folder = directories.get(directory);
      if (!folder) {
        const row = { relativePath: directory, name: names[i]!, isDirectory: true, fileCount: 0 };
        folder = { row, children: [] };
        directories.set(directory, folder);
        children.push(row);
      }
      folder.row.fileCount++;
      // Use the first discovered image under this folder, including nested images.
      if (isImage && !thumbnailPaths.has(directory)) thumbnailPaths.set(directory, item.key);
      children = folder.children;
    }
    children.push({
      relativePath,
      name: item.displayName || names[names.length - 1],
      isDirectory: false,
    });
  }

  const listing = (directory: string): DirectoryListing => {
    const entries = directory === "" ? root : directories.get(directory)?.children ?? [];
    return { entries, childCount: entries.length };
  };
  return { itemsByPath, thumbnailPaths, listing };
}
