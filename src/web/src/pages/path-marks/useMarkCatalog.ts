import type { ExplorerDirectorySource } from "@/core/models/FileExplorer/DirectoryPage";
import type { ExplorerEntry } from "@/components/FileExplorer";
import type { PathMarkGroup } from "@/pages/path-mark-config/hooks/usePathMarks";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { buildMarkCatalog } from "./catalog";
import BApi from "@/sdk/BApi";

export function useMarkCatalog(groups: readonly PathMarkGroup[]) {
  const { t } = useTranslation();
  const index = useMemo(() => buildMarkCatalog(groups), [groups]);
  const [location, setLocation] = useState<string>();
  const current = location ? (index.keysByPath.get(location) ?? "") : "";
  const loadChildren = useCallback(async (key: string) => index.listing(key), [index]);
  const source = useMemo<ExplorerDirectorySource>(
    () => ({
      directory: current,
      parentDirectory: index.nodes.get(current)?.parentKey,
      directoryLabel: index.getPath(current),
      rootLabel: t("pathMarks.title"),
      entries: index.listing(current).entries,
      loadChildren,
      onNavigate: (key) => setLocation(index.getPath(key)),
    }),
    [current, index, loadChildren, t],
  );
  const resolvePath = useCallback((entry: ExplorerEntry) => index.getPath(entry.path), [index]);
  const getThumbnailUrl = useCallback(
    (key: string) => {
      if (index.nodes.get(key)?.group?.exists === false) return;
      const path = index.thumbnailPaths.get(key);
      if (path) return BApi.tool.getThumbnailUrl({ path, w: 320, h: 320 });
    },
    [index],
  );
  return { index, source, resolvePath, getThumbnailUrl };
}
