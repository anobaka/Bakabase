import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";

import { usePathMarkExplorer } from "../hooks/usePathMarkExplorer";

import { FileExplorer } from "@/components/FileExplorer";
import "@/components/FileExplorer/LibraryExplorer.scss";

type Props = {
  rootPath?: string;
  allMarks: PathMark[];
  onMarksChanged: () => void;
  onInitialized?: (path?: string) => void;
  onFolderSelected?: (path?: string) => void;
};

export default function PathMarkTreeView({
  rootPath,
  allMarks,
  onMarksChanged,
  onInitialized,
  onFolderSelected,
}: Props) {
  const extensions = usePathMarkExplorer({ allMarks, librarySetup: true, onChanged: onMarksChanged });

  return (
    <FileExplorer
      {...extensions}
      expandable
      folderThumbnails
      appearance="compact"
      capabilities={["select", "multi-select", "range-select", "enter-directory"]}
      inspectorModalProps={{
        className: "bk-root bk-library-setup bk-explorer-inspector",
        "data-bk-theme": "app",
        "data-bk-density": "compact",
      }}
      rootPath={rootPath}
      selectable="multiple"
      onInitialized={onInitialized}
      onSelected={(entries) =>
        onFolderSelected?.(
          entries.length === 1 && entries[0].isDirectoryOrDrive ? entries[0].path : undefined,
        )
      }
    />
  );
}
