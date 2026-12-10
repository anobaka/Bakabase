import type { PlayableItem } from "@/core/models/Resource";
import type { ExplorerView } from "@/components/FileExplorer/useExplorerView";

import { PlayCircleOutlined } from "@ant-design/icons";
import { lazy, Suspense, useCallback, useMemo, useState } from "react";

import { buildPlayableFileTree } from "./playableFileTree";

import { Spinner } from "@/components/bakaui";
import { managedResourceAssetUrl } from "@/features/management/resourceApi";
import { useResourceOwner, useResourceOwnerKey } from "@/features/management/resourceContext";
import BApi from "@/sdk/BApi";

const FileExplorer = lazy(() => import("@/components/FileExplorer/FileExplorer"));
const thumbnailSize = 320;

type Props = {
  items: PlayableItem[];
  resourceId: number;
  resourceDirectory?: string;
  onPlay: (item: PlayableItem) => void;
  view?: ExplorerView;
  onViewChange?: (view: ExplorerView) => void;
  hideViewMenu?: boolean;
  maxContentHeight?: number;
};

function ResourceFilePicker({
  items,
  resourceId,
  resourceDirectory,
  onPlay,
  view,
  onViewChange,
  hideViewMenu,
  maxContentHeight = 540,
}: Props) {
  const owner = useResourceOwner();
  const [directory, setDirectory] = useState("");
  const tree = useMemo(
    () => buildPlayableFileTree(items, resourceDirectory),
    [items, resourceDirectory],
  );
  const directoryPage = useMemo(() => {
    // Discovery can refresh the candidate objects while the picker is open.
    // Keep the chosen directory, but always show the latest available files.
    const current = tree.listing(directory).childCount ? directory : "";
    return {
      directory: current,
      entries: tree.listing(current).entries,
      loadChildren: async (directory: string) => tree.listing(directory),
      onNavigate: setDirectory,
    };
  }, [directory, tree]);
  const getThumbnailUrl = useCallback((relativePath: string) => {
    const path = tree.thumbnailPaths.get(relativePath);
    if (!path) return;
    if (owner && !owner.isLocal) {
      return managedResourceAssetUrl(owner, resourceId, path, true, thumbnailSize, thumbnailSize);
    }
    return BApi.tool.getThumbnailUrl({ path, w: thumbnailSize, h: thumbnailSize });
  }, [tree, owner, resourceId]);

  return (
    <Suspense fallback={<Spinner size="sm" />}>
      <FileExplorer
        defaultView="list"
        directoryPage={directoryPage}
        fileActionIcon={<PlayCircleOutlined aria-hidden />}
        getThumbnailUrl={getThumbnailUrl}
        hideViewMenu={hideViewMenu}
        maxContentHeight={maxContentHeight}
        view={view}
        onActivateFile={(path) => {
          const item = tree.itemsByPath.get(path);
          if (item) onPlay(item);
        }}
        onViewChange={onViewChange}
      />
    </Suspense>
  );
}

export default function PlayableFilePicker(props: Props) {
  const ownerKey = useResourceOwnerKey();
  return <ResourceFilePicker key={JSON.stringify([ownerKey, props.resourceId, props.resourceDirectory])} {...props} />;
}
