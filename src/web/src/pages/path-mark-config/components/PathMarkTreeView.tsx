import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";

import { FileExplorer } from "@/components/FileExplorer";
import { usePathMarkExplorer } from "../hooks/usePathMarkExplorer";

type Props = {
  rootPath?: string;
  allMarks: PathMark[];
  onMarksChanged: () => void;
  onInitialized?: (path?: string) => void;
};

export default function PathMarkTreeView({
  rootPath,
  allMarks,
  onMarksChanged,
  onInitialized,
}: Props) {
  const extensions = usePathMarkExplorer({ allMarks, onChanged: onMarksChanged });
  return (
    <FileExplorer
      {...extensions}
      expandable
      folderThumbnails
      capabilities={["select", "multi-select", "range-select", "enter-directory"]}
      rootPath={rootPath}
      selectable="multiple"
      onInitialized={onInitialized}
    />
  );
}
