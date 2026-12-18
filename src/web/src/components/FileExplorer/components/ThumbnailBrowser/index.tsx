import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AutoSizer } from "react-virtualized";
import { LuArrowUp, LuChevronRight, LuFolderTree } from "react-icons/lu";
import { Button as ActionButton } from "@/components/bakaui-next";
import { Button, Modal } from "@/components/bakaui";
import { DirectoryTree, useDirectoryNavigation } from "./DirectoryNavigation";
import ThumbnailGrid from "./ThumbnailGrid";
import type { ThumbnailBrowserProps } from "./types";
import "./index.scss";

export { thumbnailSizes, minThumbnailSize, defaultThumbnailSize, maxThumbnailSize } from "./types";
export type { ThumbnailBrowserProps, ThumbnailEntry } from "./types";

function Browser(props: ThumbnailBrowserProps) {
  const { t } = useTranslation();
  const { rootPath, directory, maxContentHeight, active = true } = props;
  const navigation = useDirectoryNavigation(props);
  const [overlay, setOverlay] = useState<"tree" | "path">();
  const [gridHeight, setGridHeight] = useState(180);
  const positions = useRef(new Map<string, number>());
  const focuses = useRef(new Map<string, string>());
  const { lineage } = navigation;

  const navigate: ThumbnailBrowserProps["onNavigate"] = (path, event) => {
    setOverlay(undefined);
    if (path === directory) navigation.reveal(path);
    else props.onNavigate(path, event);
  };
  if (!active) return null;
  const showNavigation = directory !== rootPath || props.entries.some(entry => entry.isDirectory);
  const tree = <DirectoryTree navigation={navigation} directory={directory} onNavigate={navigate} getEntryDropProps={props.getEntryDropProps} />;
  return (
    <div className="thumbnail-browser" style={maxContentHeight ? {
      height: `min(${Math.min(maxContentHeight, gridHeight + (showNavigation ? 38 : 0))}px, 64dvh)`,
    } : undefined}>
      <div className="thumbnail-layout" data-flat={!showNavigation}>
        {showNavigation && <aside className="thumbnail-sidebar" aria-label={t("fileExplorer.thumbnails.folders")}>
          <h3>{t("fileExplorer.thumbnails.folders")}</h3>
          {tree}
        </aside>}
        <div className="thumbnail-pane">
          {showNavigation && <nav className="thumbnail-crumbs" aria-label={t("fileExplorer.navigation.path")}>
            <Button isIconOnly size="sm" variant="light" className="thumbnail-mobile-toggle"
              aria-label={t("fileExplorer.thumbnails.showFolders")} aria-haspopup="dialog"
              onPress={() => setOverlay("tree")}><LuFolderTree /></Button>
            <ActionButton intent="ghost" iconOnly size="sm" aria-label={t("fileExplorer.navigation.parent")}
              isDisabled={directory === rootPath} onPress={() => navigate(lineage.at(-2)?.path ?? rootPath)}>
              <LuArrowUp />
            </ActionButton>
            <div className="thumbnail-crumb-trail">
              {lineage.map((node, index) => {
                if (lineage.length > 3 && index > 0 && index < lineage.length - 2) {
                  return index === 1 ? <span key="path-ellipsis" className="thumbnail-crumb">
                    <LuChevronRight aria-hidden />
                    <ActionButton intent="ghost" size="sm" aria-label={t("fileExplorer.thumbnails.fullPath")}
                      aria-haspopup="dialog" onPress={() => setOverlay("path")}>…</ActionButton>
                  </span> : null;
                }
                return (
                <span key={node.path} className="thumbnail-crumb">
                  {index > 0 && <LuChevronRight aria-hidden />}
                  {node.path === directory ? <strong aria-current="location" title={node.name}>{node.name}</strong> : (
                    <ActionButton intent="ghost" size="sm" title={node.name} onPress={() => navigate(node.path)}>
                      {node.name}
                    </ActionButton>
                  )}
                </span>
                );
              })}
            </div>
          </nav>}
          <div className="thumbnail-grid-viewport">
            <AutoSizer>
              {({ width, height }) => width > 0 && height > 0 ? (
                <ThumbnailGrid key={directory} {...props} onNavigate={navigate} width={width} height={height}
                  initialTop={positions.current.get(directory) ?? 0}
                  focusPath={focuses.current.get(directory) ?? props.selectedPaths?.at(-1)}
                  onNaturalHeight={setGridHeight}
                  onScrollTop={top => positions.current.set(directory, top)}
                  onFocusPath={path => focuses.current.set(directory, path)} />
              ) : null}
            </AutoSizer>
          </div>
        </div>
      </div>
      {overlay && showNavigation && (
        <Modal size="sm" footer={false} visible title={t(overlay === "tree" ?
          "fileExplorer.thumbnails.folders" : "fileExplorer.navigation.path")}
          onClose={() => setOverlay(undefined)}>
          {overlay === "tree" ? <div className="thumbnail-mobile-tree">{tree}</div> :
            <nav className="thumbnail-path-list" aria-label={t("fileExplorer.navigation.path")}>
              {lineage.map(node => <Button key={node.path} size="sm" variant="light"
                aria-current={node.path === directory ? "location" : undefined}
                onPress={() => navigate(node.path)}>{node.name}</Button>)}
            </nav>}
        </Modal>
      )}
    </div>
  );
}

export default function ThumbnailBrowser(props: ThumbnailBrowserProps) {
  return <Browser key={props.rootPath} {...props} />;
}
