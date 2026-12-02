import type { DirectoryListing } from "@/core/models/FileExplorer/DirectoryPage";
import type { PathMarkGroup } from "@/pages/path-mark-config/hooks/usePathMarks";
import { IwFsType, ExtensionMediaTypes, MediaType } from "@/sdk/constants";

interface CatalogNode {
  key: string;
  parentKey?: string;
  name: string;
  path: string;
  group?: PathMarkGroup;
  children: Map<string, CatalogNode>;
}

function pathParts(path: string) {
  const windows = /^(?:[a-z]:([\\/]|$)|[\\/]{2})/i.test(path);
  const normalized = windows ? path.replace(/\\/g, "/") : path;
  const parts = normalized.split("/").filter(Boolean);
  if (normalized.startsWith("//")) parts.unshift("//" + parts.splice(0, 2).join("/"));
  else if (/^[a-z]:(\/|$)/i.test(normalized)) parts[0] += "/";
  else if (normalized.startsWith("/")) parts.unshift("/");
  return { windows, parts };
}

export function isCatalogDescendant(parent: string, candidate: string) {
  const root = pathParts(parent);
  const child = pathParts(candidate);
  if (
    root.windows !== child.windows ||
    !root.parts.length ||
    root.parts.length >= child.parts.length
  )
    return false;
  return root.parts.every((part, i) =>
    root.windows ? part.toLowerCase() === child.parts[i].toLowerCase() : part === child.parts[i],
  );
}

function joinPath(parent: string, name: string) {
  return parent ? parent.replace(/\/?$/, "/") + name : name;
}

/** Only configured paths and their connecting ancestors belong in this catalog. */
export function buildMarkCatalog(groups: readonly PathMarkGroup[]) {
  const roots = new Map<string, CatalogNode>();
  for (const group of groups) {
    const { windows, parts } = pathParts(group.path);
    let children = roots;
    let parent: CatalogNode | undefined;
    for (const [i, name] of parts.entries()) {
      const key = windows ? name.toLowerCase() : name;
      let node = children.get(key);
      if (!node) {
        const segment = encodeURIComponent(key);
        node = {
          key: parent ? parent.key + "/" + segment : segment,
          name,
          path: joinPath(parent?.path ?? "", name),
          children: new Map(),
        };
        children.set(key, node);
      }
      if (i === parts.length - 1) node.group = group;
      children = node.children;
      parent = node;
    }
  }

  const nodes = new Map<string, CatalogNode>();
  const keysByPath = new Map<string, string>();
  const listings = new Map<string, DirectoryListing>();
  const thumbnailPaths = new Map<string, string>();
  function collect(children: Map<string, CatalogNode>, parentKey: string) {
    const entries = [...children.values()]
      .map((start) => {
        let node = start;
        let name = node.name;
        // Keep paths such as /Volumes/media/archive on one row until a branch or a mark.
        while (!node.group && node.children.size === 1) {
          node = node.children.values().next().value!;
          name = joinPath(name, node.name);
        }
        const key = node.key;
        node.parentKey = parentKey;
        const path = node.group?.path ?? node.path;
        nodes.set(key, node);
        keysByPath.set(path, key);
        const childType = node.group?.fsType;
        const isDirectory =
          node.children.size > 0 ||
          childType == null ||
          childType === IwFsType.Invalid ||
          childType === IwFsType.Directory ||
          childType === IwFsType.Drive;
        if (node.children.size) collect(node.children, key);
        if (node.group?.exists && !isDirectory) {
          const ext = path.match(/\.[^./\\]+$/)?.[0].toLowerCase();
          if (childType === IwFsType.Image || (ext && ExtensionMediaTypes[ext] === MediaType.Image))
            thumbnailPaths.set(key, path);
        }
        const cover = thumbnailPaths.get(key);
        if (parentKey && cover && !thumbnailPaths.has(parentKey))
          thumbnailPaths.set(parentKey, cover);
        return {
          relativePath: key,
          name,
          isDirectory,
          children: isDirectory ? (listings.get(key)?.entries ?? []) : undefined,
          expanded: node.children.size > 0,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    listings.set(parentKey, { entries, childCount: entries.length });
  }

  collect(roots, "");
  return {
    nodes,
    keysByPath,
    thumbnailPaths,
    getPath: (key: string) => {
      const node = nodes.get(key);
      return node?.group?.path ?? node?.path;
    },
    listing: (key: string): DirectoryListing => listings.get(key) ?? { entries: [], childCount: 0 },
  };
}
