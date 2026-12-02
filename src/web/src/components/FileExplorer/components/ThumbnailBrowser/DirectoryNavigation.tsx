import { entryDropHandlers, type ExplorerPresentation } from "../../entryPresentation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AutoSizer, List } from "react-virtualized";
import { useTranslation } from "react-i18next";
import { LuChevronRight, LuFolder, LuFolderOpen, LuRefreshCw } from "react-icons/lu";
import { Button, Spinner } from "@/components/bakaui";
import type { ThumbnailBrowserProps, ThumbnailEntry } from "./types";

interface DirectoryNode { path: string; name: string }
type Listing = { folders: DirectoryNode[]; status: "ready" | "loading" | "error" };
type Listings = ReadonlyMap<string, Listing>;
type NavigationProps = Pick<ThumbnailBrowserProps, "directory" | "entries" | "loadChildren" | "rootPath" | "rootLabel" | "directoryLabel" | "active" | "listingVersion">;

const childFolders = (items: readonly ThumbnailEntry[]) => items.filter(item => item.isDirectory);
const ready = (folders: DirectoryNode[]): Listing => ({ status: "ready", folders });

/** Keep path keys opaque: the source supplies every parent/child relationship. */
export function useDirectoryNavigation({
  directory, entries, loadChildren, rootPath, rootLabel, directoryLabel, active = true, listingVersion,
}: NavigationProps) {
  const { t } = useTranslation();
  const [cache, setCache] = useState<Listings>(() => new Map());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set([rootPath]));
  const requests = useRef(new Map<string, AbortController>());
  const cachedVersion = useRef(listingVersion);
  const folders = useMemo(() => childFolders(entries), [entries]);

  const fetchFolders = (path: string) => {
    if (requests.current.has(path)) return;
    const request = new AbortController();
    requests.current.set(path, request);
    setCache(prev => new Map(prev).set(path, { folders: [], status: "loading" }));
    Promise.resolve().then(() => loadChildren(path, request.signal)).then(items => {
      if (!request.signal.aborted) setCache(prev => new Map(prev).set(path, ready(childFolders(items))));
    }).catch(() => {
      if (!request.signal.aborted) setCache(prev => new Map(prev).set(path, { folders: [], status: "error" }));
    }).finally(() => {
      if (requests.current.get(path) === request) requests.current.delete(path);
    });
  };

  // The controlled page is authoritative, including after edits or a page change.
  useEffect(() => {
    if (!active) return;
    const replaced = cachedVersion.current !== listingVersion;
    cachedVersion.current = listingVersion;
    if (replaced) {
      for (const request of requests.current.values()) request.abort();
      requests.current.clear();
    } else {
      requests.current.get(directory)?.abort();
      requests.current.delete(directory);
    }
    setCache(prev => new Map(replaced ? undefined : prev).set(directory, ready(folders)));
  }, [active, directory, folders, listingVersion]);

  useEffect(() => {
    if (!active) return;
    for (const path of expanded) {
      if (path !== directory && (!cache.has(path) || cache.get(path)?.status === "loading") && !requests.current.has(path))
        fetchFolders(path);
    }
  }, [active, expanded, directory, cache, loadChildren]);

  useEffect(() => () => {
    for (const request of requests.current.values()) request.abort();
    requests.current.clear();
  }, [active]);

  const rootName = rootLabel || t<string>("fileExplorer.thumbnails.root");
  const root = useMemo(() => ({ path: rootPath, name: rootName }), [rootPath, rootName]);
  const lineage = useMemo(() => {
    if (directory === rootPath) return [root];
    const parents = new Map<string, { node: DirectoryNode; parent: string }>();
    for (const [parent, listing] of cache) {
      for (const node of listing.folders) parents.set(node.path, { node, parent });
    }
    const chain: DirectoryNode[] = [];
    const visited = new Set<string>();
    let path = directory;
    while (path !== rootPath && !visited.has(path)) {
      visited.add(path);
      const known = parents.get(path);
      chain.push(known?.node ?? { path, name: (path === directory && directoryLabel) || path });
      if (!known) break;
      path = known.parent;
    }
    return [root, ...chain.reverse()];
  }, [cache, directory, directoryLabel, root, rootPath]);

  const previousTrail = useRef<string[]>([]);
  useEffect(() => {
    if (!active) return;
    const paths = lineage.map(node => node.path);
    if (paths.length === previousTrail.current.length && paths.every((p, i) => p === previousTrail.current[i])) return;
    previousTrail.current = paths;
    setExpanded(prev => paths.every(path => prev.has(path)) ? prev : new Set([...prev, ...paths]));
  }, [lineage, active]);

  const toggle = (path: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };
  const reveal = (path: string) => setExpanded(prev => new Set(prev).add(path));
  return { cache, expanded, root, lineage, toggle, retry: fetchFolders, reveal };
}

type TreeProps = Pick<ExplorerPresentation, "getEntryDropProps"> & {
  navigation: ReturnType<typeof useDirectoryNavigation>;
  directory: string;
  onNavigate: (path: string) => void;
};

export function DirectoryTree({ navigation, directory, onNavigate, getEntryDropProps }: TreeProps) {
  const { cache, expanded, root, toggle, retry } = navigation;
  const { t } = useTranslation();
  const rows = useMemo(() => {
    const visible: { node: DirectoryNode; depth: number }[] = [];
    const stack = [{ node: root, depth: 0 }];
    const seen = new Set<string>();
    while (stack.length) {
      const row = stack.pop()!;
      if (seen.has(row.node.path)) continue;
      seen.add(row.node.path);
      visible.push(row);
      const children = expanded.has(row.node.path) && cache.get(row.node.path)?.folders;
      if (children) for (let i = children.length - 1; i >= 0; i--) {
        stack.push({ node: children[i]!, depth: row.depth + 1 });
      }
    }
    return visible;
  }, [cache, expanded, root]);

  return (
    <div className="thumbnail-folders-list">
      <AutoSizer>
        {({ width, height }) => (
          <List width={width} height={height} rowHeight={32} rowCount={rows.length}
            scrollToIndex={rows.findIndex(row => row.node.path === directory)}
            tabIndex={-1} role="list" aria-label={t("fileExplorer.thumbnails.folders")}
            rowRenderer={({ index, key, style }) => {
              const { node, depth } = rows[index]!;
              const listing = cache.get(node.path);
              const open = expanded.has(node.path);
              const current = directory === node.path;
              const Icon = current ? LuFolderOpen : LuFolder;
              const action = listing?.status === "error" ? t("fileExplorer.storage.retry") :
                t(open ? "fileExplorer.contextMenu.collapse" : "fileExplorer.contextMenu.expand");
              return (
                <div key={key} role="listitem" className="thumbnail-tree-row" data-current={current}
                  {...(node.path ? entryDropHandlers(getEntryDropProps?.({ ...node, isDirectory: true })) : undefined)}
                  style={{ ...style, paddingInlineStart: Math.min(depth, 8) * 10 }}>
                  {listing?.status !== "ready" || listing.folders.length > 0 ? (
                    <Button isIconOnly size="sm" variant="light" className="thumbnail-tree-toggle"
                      aria-label={`${action} ${node.name}`} aria-expanded={open}
                      onPress={() => listing?.status === "error" ? retry(node.path) : toggle(node.path)}>
                      {listing?.status === "loading" ? <Spinner size="sm" /> : listing?.status === "error" ?
                        <LuRefreshCw /> : <LuChevronRight className={open ? "rotate-90" : undefined} />}
                    </Button>
                  ) : <span className="thumbnail-tree-gap" />}
                  <Button variant="light" size="sm" className="thumbnail-tree-label" title={node.name}
                    aria-current={current ? "location" : undefined} onPress={() => onNavigate(node.path)}>
                    <Icon aria-hidden /><span>{node.name}</span>
                  </Button>
                </div>
              );
            }} />
        )}
      </AutoSizer>
    </div>
  );
}
