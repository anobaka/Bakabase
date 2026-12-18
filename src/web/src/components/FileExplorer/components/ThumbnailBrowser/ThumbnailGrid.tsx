import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { List, type ListRowRenderer } from "react-virtualized";
import { LuCheck, LuChevronRight, LuPlayCircle, LuMoreHorizontal, LuFolder, LuMinus, LuPlus } from "react-icons/lu";
import { Button as ActionButton } from "@/components/bakaui-next";
import { Button } from "@/components/bakaui";
import EntryBadges from "../EntryBadges";
import { entryDropHandlers, isExplorerBadgeTarget } from "../../entryPresentation";
import FileSystemEntryIcon from "@/components/FileSystemEntryIcon";
import { IconType } from "@/sdk/constants";
import { thumbnailSizes, type ThumbnailBrowserProps, type ThumbnailEntry } from "./types";

const gutter = 8;
const sidePadding = 10;
const headingHeight = 38;
const badgeBandHeight = 24;

type GridProps = ThumbnailBrowserProps & {
  width: number;
  height: number;
  initialTop: number;
  onScrollTop: (top: number) => void;
  onNaturalHeight: (height: number) => void;
  focusPath?: string;
  onFocusPath: (path: string) => void;
};

function Thumbnail({ entry, url }: { entry: ThumbnailEntry; url?: string | null }) {
  const [failed, setFailed] = useState<string | undefined>();
  const image = url && url !== failed;
  if (entry.isDirectory) return (
    <span className="thumbnail-folder-art">
      {image && <img alt="" decoding="async" loading="lazy" src={url} onError={() => setFailed(url)} />}
      <LuFolder aria-hidden className={image ? "with-cover" : undefined} />
    </span>
  );
  return (
    <span className="thumbnail-media">
      {image ? <img alt="" decoding="async" loading="lazy" src={url} onError={() => setFailed(url)} /> :
        <FileSystemEntryIcon metadataOnly type={IconType.Dynamic} path={entry.path || entry.name} size={30} />}
    </span>
  );
}

export default function ThumbnailGrid({
  entries, size, onSizeChange, width, height, initialTop, onScrollTop, onNaturalHeight, focusPath, onFocusPath,
  selectedPaths, onSelect, onActivate, onNavigate, onContextMenu, getThumbnailUrl, folderThumbnails, renderDetails,
  renderFileOverlay, fileActionIcon,
  getEntryBadges, getEntryHighlight, getEntryDropProps, onInspectEntry, singleClickActivation,
}: GridProps) {
  const { t } = useTranslation();
  const list = useRef<List>(null);
  const grid = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | undefined>(focusPath);
  const initialPosition = useRef(initialTop);
  const selection = useMemo(() => new Set(selectedPaths), [selectedPaths]);
  const { folders, files } = useMemo(() => ({
    folders: entries.filter(entry => entry.isDirectory),
    files: entries.filter(entry => !entry.isDirectory),
  }), [entries]);
  const items = useMemo(() => [...folders, ...files], [folders, files]);
  // Keep the scrollbar gutter available even if the OS uses non-overlay scrollbars.
  const contentWidth = Math.max(1, width - 2 * sidePadding - 14);
  const columnsFor = (widthPerTile: number) =>
    Math.max(1, Math.floor((contentWidth + gutter) / (widthPerTile + gutter)));
  const fileColumns = width >= 260 && width <= 390
    ? size <= thumbnailSizes[0] ? 3 : size >= thumbnailSizes[2] ? 1 : 2
    : columnsFor(size);
  const folderColumns = folderThumbnails ? fileColumns : columnsFor(150);
  const tileWidth = (contentWidth - gutter * (fileColumns - 1)) / fileColumns;
  const footerHeight = getEntryBadges ? badgeBandHeight : 0;
  const folderHeight = (folderThumbnails ? Math.ceil((tileWidth - 8) / 1.78) + 40 + gutter : 49) + footerHeight;
  const fileHeight = Math.ceil((tileWidth - 8) / 1.24) + 34 + gutter + footerHeight;
  const folderRowCount = Math.ceil(folders.length / folderColumns);
  const fileHeader = folders.length ? folderRowCount + 1 : 0;
  const rowCount = fileHeader + (files.length ? 1 + Math.ceil(files.length / fileColumns) : 0);
  const rowFor = (item: number) => item < folders.length ? 1 + Math.floor(item / folderColumns) :
    fileHeader + 1 + Math.floor((item - folders.length) / fileColumns);
  const rowHeight = ({ index }: { index: number }) => index === 0 || index === fileHeader
    ? headingHeight : index < fileHeader ? folderHeight : fileHeight;
  const naturalHeight = (folders.length ? headingHeight + folderRowCount * folderHeight : 0) +
    (files.length ? headingHeight + Math.ceil(files.length / fileColumns) * fileHeight : 0);
  useLayoutEffect(() => onNaturalHeight(Math.max(60, naturalHeight)), [naturalHeight, onNaturalHeight]);

  useLayoutEffect(() => {
    list.current?.recomputeRowHeights();
    list.current?.forceUpdateGrid();
  }, [
    fileHeight,
    folderHeight,
    fileHeader,
    folderColumns,
    fileColumns,
    entries,
    selectedPaths,
    renderFileOverlay,
  ]);

  useLayoutEffect(() => {
    const target = items.findIndex(item => item.path === focusPath);
    if (initialPosition.current > 0) list.current?.scrollToPosition(initialPosition.current);
    else if (target >= 0) list.current?.scrollToRow(rowFor(target));
    // A focused card that was scrolled away before leaving must not steal focus later.
    const frame = requestAnimationFrame(() => {
      if (pendingFocus.current === focusPath) pendingFocus.current = undefined;
    });
    return () => cancelAnimationFrame(frame);
  }, []); // This grid is keyed to its directory; restore when revisiting or switching views.

  const activate = (entry: ThumbnailEntry, event?: MouseEvent) => {
    if (entry.isDirectory) onNavigate(entry.path, event);
    else onActivate?.(entry.path, event);
  };
  const click = (entry: ThumbnailEntry, event: MouseEvent) => {
    event.stopPropagation();
    if (singleClickActivation) activate(entry, event);
    else if (event.detail <= 1) onSelect?.(entry.path, event);
  };
  const openMenu = (entry: ThumbnailEntry, event: MouseEvent) => {
    if (!onContextMenu) return;
    event.stopPropagation();
    event.preventDefault();
    onContextMenu(event, entry.path);
  };

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isExplorerBadgeTarget(event.target)) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-thumbnail-index]");
    if (!target || event.altKey || event.ctrlKey || event.metaKey) return;
    const index = Number(target.dataset.thumbnailIndex);
    const item = items[index];
    if (!item) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (singleClickActivation) activate(item);
      else if (event.key === "Enter") {
        // Filesystem hosts use the same cancellable double-click event for mouse and keyboard.
        target.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, cancelable: true, detail: 2 }));
      } else onSelect?.(item.path, event);
      return;
    }
    const columns = item.isDirectory ? folderColumns : fileColumns;
    const steps: Record<string, number> = { ArrowUp: -columns, ArrowDown: columns, ArrowLeft: -1, ArrowRight: 1 };
    const step = steps[event.key];
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (step != null) next = Math.min(items.length - 1, Math.max(0, index + step));
    else return;
    event.preventDefault();
    event.stopPropagation();
    const destination = items[next]!;
    pendingFocus.current = destination.path;
    // A windowed destination may mount after the originating button leaves the viewport.
    list.current?.scrollToRow(rowFor(next));
    const button = grid.current?.querySelector<HTMLElement>(`[data-thumbnail-index="${next}"]`);
    if (button) {
      pendingFocus.current = undefined;
      button.focus({ preventScroll: true });
    }
    if (!singleClickActivation) onSelect?.(destination.path, event);
  };

  const rowRenderer: ListRowRenderer = ({ index, style, key }) => {
    if (index === 0 || index === fileHeader) {
      const fileSection = index === fileHeader;
      return (
        <div key={key} style={style} className="thumbnail-section">
          <span>{t(fileSection ? "fileExplorer.thumbnails.files" : "fileExplorer.thumbnails.folders")}
            {" · "}{fileSection ? files.length : folders.length}</span>
          <span className="thumbnail-rule" />
          {(fileSection || (folderThumbnails && !files.length)) && (
            <div className="thumbnail-zoom" role="group" aria-label={t("fileExplorer.thumbnails.size")}>
              <ActionButton iconOnly size="sm" aria-label={t("fileExplorer.thumbnails.smaller")}
                isDisabled={size <= thumbnailSizes[0]} onPress={() => onSizeChange(
                  [...thumbnailSizes].reverse().find(value => value < size) ?? thumbnailSizes[0])}><LuMinus /></ActionButton>
              <ActionButton iconOnly size="sm" aria-label={t("fileExplorer.thumbnails.larger")}
                isDisabled={size >= thumbnailSizes[2]} onPress={() => onSizeChange(
                  thumbnailSizes.find(value => value > size) ?? thumbnailSizes[2])}><LuPlus /></ActionButton>
            </div>
          )}
        </div>
      );
    }

    const isFolderRow = index < fileHeader;
    const columns = isFolderRow ? folderColumns : fileColumns;
    const offset = isFolderRow ? (index - 1) * columns : folders.length + (index - fileHeader - 1) * columns;
    const end = Math.min(offset + columns, isFolderRow ? folders.length : items.length);
    return (
      <div key={key} className="thumbnail-grid-row" style={{ ...style, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {items.slice(offset, end).map((entry, i) => {
          const selected = selection.has(entry.path);
          const highlight = getEntryHighlight?.(entry);
          const badges = getEntryBadges?.(entry);
          return (
            <div key={entry.path} className={`thumbnail-card ${entry.isDirectory ? "is-folder" : "is-file"}`}
              {...entryDropHandlers(getEntryDropProps?.(entry))} data-highlighted={highlight || undefined}
              data-folder-preview={entry.isDirectory && folderThumbnails} data-badge-band={!!getEntryBadges}
              data-selected={selected} data-manage={!singleClickActivation} data-menu={!!onContextMenu}
              onContextMenu={event => openMenu(entry, event)}>
              <Button className="thumbnail-card-button" radius="none" size="sm" variant="light"
                isDisabled={!entry.isDirectory && singleClickActivation && !onActivate}
                ref={button => {
                  if (button && pendingFocus.current === entry.path) {
                    pendingFocus.current = undefined;
                    button.focus({ preventScroll: true });
                  }
                }}
                aria-label={entry.name} title={entry.name} aria-pressed={singleClickActivation ? undefined : selected}
                data-entry-path={entry.path} data-thumbnail-index={offset + i} onFocus={() => onFocusPath(entry.path)}
                onClick={event => click(entry, event)}
                onDoubleClick={event => {
                  event.stopPropagation();
                  if (!singleClickActivation) activate(entry, event);
                }}>
                <Thumbnail entry={entry} url={getThumbnailUrl?.(entry)} />
                <span className="thumbnail-label">
                  <span className="thumbnail-name">{entry.name}</span>
                  {entry.isDirectory && entry.fileCount != null && <small>{t("fileExplorer.row.fileCount", { count: entry.fileCount })}</small>}
                  {selected ? <LuCheck aria-hidden /> : entry.isDirectory ? (singleClickActivation && <LuChevronRight aria-hidden />) :
                    singleClickActivation && onActivate ? (fileActionIcon ?? <LuPlayCircle aria-hidden />) : null}
                </span>
              </Button>
              {!entry.isDirectory && renderFileOverlay && (
                <div
                  className="thumbnail-card-overlay"
                  role="presentation"
                  onClick={(event) => event.stopPropagation()}
                  onDoubleClick={(event) => event.stopPropagation()}
                >
                  {renderFileOverlay(entry)}
                </div>
              )}
              {entry.isDirectory && !singleClickActivation && <Button isIconOnly size="sm" variant="light"
                className="thumbnail-enter" aria-label={`${t("fileExplorer.shortcut.enterDirectory")} ${entry.name}`}
                onClick={event => { event.stopPropagation(); onNavigate(entry.path, event); }}><LuChevronRight /></Button>}
              {onContextMenu && <Button isIconOnly size="sm" variant="flat" className="thumbnail-more"
                aria-label={t("fileExplorer.row.actions", { name: entry.name })}
                onClick={event => openMenu(entry, event)}><LuMoreHorizontal /></Button>}
              {highlight && <span className="explorer-thumbnail-highlight">{highlight}</span>}
              {badges && <div className="thumbnail-badges"><EntryBadges entry={entry} badges={badges} onInspectEntry={onInspectEntry} /></div>}
              {renderDetails && <div className="thumbnail-details">{renderDetails(entry)}</div>}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div ref={grid} data-thumbnail-grid="" onKeyDownCapture={moveFocus}>
      {rowCount > 0 ? <List ref={list} width={width} height={height} overscanRowCount={2}
        entries={entries} selectedPaths={selectedPaths} renderFileOverlay={renderFileOverlay}
        estimatedRowSize={files.length ? fileHeight : folderHeight}
        role="group" aria-label={t("fileExplorer.thumbnails.files")} tabIndex={-1} rowCount={rowCount}
        rowHeight={rowHeight} rowRenderer={rowRenderer} onScroll={({ scrollTop }) => onScrollTop(scrollTop)} /> :
        <p className="thumbnail-empty">{t("fileExplorer.empty.noContent")}</p>}
    </div>
  );
}
