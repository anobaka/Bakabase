import type { PlayableItem } from "@/core/models/Resource";

import { PlayCircleOutlined } from "@ant-design/icons";
import { lazy, Suspense, useMemo } from "react";

import { buildPlayableFileTree } from "./playableFileTree";

import { Spinner } from "@/components/bakaui";

const FileExplorer = lazy(() => import("@/components/FileExplorer/FileExplorer"));

type Props = {
  items: PlayableItem[];
  resourceDirectory?: string;
  onPlay: (item: PlayableItem) => void;
};

export default function PlayableFilePicker({ items, resourceDirectory, onPlay }: Props) {
  const tree = useMemo(
    () => buildPlayableFileTree(items, resourceDirectory),
    [items, resourceDirectory],
  );
  const directoryPage = useMemo(
    () => ({
      directory: "",
      entries: tree.listing("").entries,
      loadChildren: async (directory: string) => tree.listing(directory),
    }),
    [tree],
  );

  return (
    <Suspense fallback={<Spinner size="sm" />}>
      <FileExplorer
        directoryPage={directoryPage}
        fileActionIcon={<PlayCircleOutlined aria-hidden />}
        maxContentHeight={400}
        onActivateFile={(path) => {
          const item = tree.itemsByPath.get(path);
          if (item) onPlay(item);
        }}
      />
    </Suspense>
  );
}
