"use client";
import type { IEntryFilter } from "@/core/models/FileExplorer/Entry";
import type { ExplorerRowPresentation } from "./entryPresentation";
import { entryDropHandlers, isExplorerBadgeTarget } from "./entryPresentation";
import { thumbnailEntry } from "./thumbnailSource";
import EntryBadges from "./components/EntryBadges";
import type { Capability } from "./models";
import type { EditableFileNameRef } from "./components/EditableFileName";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CloseCircleOutlined,
  FolderOpenOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useUpdate, useUpdateEffect } from "react-use";
import { List } from "react-virtualized";
import { FiMoreHorizontal, FiPlayCircle } from "react-icons/fi";
import { LuListVideo } from "react-icons/lu";

import useExplorerPlayback from "./useExplorerPlayback";
import OperationButton from "./components/OperationButton";
import EditableFileName from "./components/EditableFileName";
import RightOperations from "./components/RightOperations";
import DirectoryEntryButton from "./components/DirectoryEntryButton";

import { Tooltip, toast } from "@/components/bakaui";
import { BTaskStatus, IconType, IwFsType } from "@/sdk/constants";

import "@szhsin/react-menu/dist/index.css";
import "@szhsin/react-menu/dist/transitions/slide.css";

import {
  ChildrenIndent,
  Entry,
  EntryProperty,
  EntryStatus,
  MainLineHeight,
} from "@/core/models/FileExplorer/Entry";
import { pageChildren } from "@/core/models/FileExplorer/DirectoryPage";
import { buildLogger, humanFileSize, standardizePath, uuidv4 } from "@/components/utils";
import FileSystemEntryIcon from "@/components/FileSystemEntryIcon";
import BApi from "@/sdk/BApi";
import { localizeBTask } from "@/core/bTaskLocalization";
import "./FileExplorerEntry.scss";
import { Button as ActionButton } from "@/components/bakaui-next";
import { Button, Modal, Popover, Spinner } from "@/components/bakaui";

import TailingOperations from "./components/TailingOperations";
import LeftIcon from "./components/LeftIcon";
import TaskOverlay from "./components/TaskOverlay";

import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useFileExplorerClipboardStore } from "@/stores/fileExplorerClipboard";
import { useUserStorageStore } from "@/stores/userStorage";

// Virtual list configuration
const VIRTUAL_LIST_OVERSCAN_ROW_COUNT = 5;
const RESIZE_DEBOUNCE_MS = 100;

export type FileExplorerEntryProps = ExplorerRowPresentation & {
  entry: Entry;
  fitExpandedFolders?: boolean;
  onDoubleClick?: (event: React.MouseEvent, entry: Entry) => void;
  /*
   * Return false will block the selection of the entry
   */
  switchSelective?: (e: Entry) => boolean;
  onChildrenLoaded?: (e: Entry) => void;
  /** Natural row height, independent of the virtual list's current viewport. */
  onContentHeightChange?: (height: number) => void;
  onRowMount?: (entry: Entry, row: HTMLElement) => void;
  filter?: IEntryFilter;
  expandable?: boolean;
  capabilities?: Capability[];

  style?: React.CSSProperties;
  onContextMenu?: (e: React.MouseEvent, entry: Entry) => void;
  onLoadFail?: (rsp: { code?: number; message?: string }, entry: Entry) => void;

  afterPlayedFirstFile?: (entry: Entry) => void;
  onActivateFile?: (relativePath: string) => void;
  fileActionIcon?: React.ReactNode;
  renderFileOverlay?: (relativePath: string) => React.ReactNode;
  /** The grid consumes the root model directly, bypassing recursive list rows. */
  externalChildren?: boolean;

  // Render props for custom decorations
  renderAfterName?: (entry: Entry) => React.ReactNode;
  renderBeforeRightOperations?: (entry: Entry) => React.ReactNode;
  onEnterDirectory?: (path: string) => void;
};

// todo: split this component into base components: simple, advance
const FileExplorerEntry = (props: FileExplorerEntryProps) => {
  const {
    style: propsStyle,
    entry: propsEntry,
    fitExpandedFolders,
    filter,
    switchSelective,
    onDoubleClick,
    capabilities,
    onChildrenLoaded,
    onContentHeightChange,
    onRowMount,
    onContextMenu = (e, entry) => {},
    onLoadFail = (rsp, entry) => {},
    expandable = true,
    afterPlayedFirstFile,
    onActivateFile,
    fileActionIcon,
    renderFileOverlay,
    externalChildren,
    getEntryBadges, getEntryHighlight, getEntryDropProps, onInspectEntry,
    renderAfterName,
    renderBeforeRightOperations,
    onEnterDirectory,
  } = props;
  const { t, i18n } = useTranslation();
  const forceUpdate = useUpdate();

  // Use global clipboard store for visual indicators
  const clipboardStore = useFileExplorerClipboardStore();
  const { createPortal } = useBakabaseContext();
  const { play, playFirstFile } = useExplorerPlayback(capabilities, afterPlayedFirstFile);

  const [entry, setEntry] = useState(propsEntry);
  const storageRootLabel = useUserStorageStore((state) =>
    state.settings?.isRestricted && state.settings.roots.some((root) => root.path === entry.path)
      ? entry.path
      : undefined,
  );
  const entryRef = useRef(entry);
  const dragStartedOnBadge = useRef(false);
  const boundRef = useRef<Entry["ref"]>();
  const mountedRef = useRef(true);

  // Memoize logger to avoid recreation on each render
  const log = useMemo(() => buildLogger(entryRef.current.path), [entry.path]);

  // Version counter to trigger useCallback updates when children/expanded change
  const [childrenVersion, setChildrenVersion] = useState(0);
  const contentHeightChanged = useRef(onContentHeightChange);
  contentHeightChanged.current = onContentHeightChange;

  // Infrastructures
  const loadingChildrenRef = useRef(false);
  const childrenRequest = useRef<AbortController>();
  const childrenStylesRef = useRef<Record<string, any>>({});
  const domRef = useRef<HTMLElement | null>(null);
  const hashRef = useRef(uuidv4());
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const pendingRenderingRef = useRef(false);
  const resizeDebounceRef = useRef<ReturnType<typeof setTimeout>>();
  const [isDragOver, setIsDragOver] = useState(false);

  useUpdateEffect(() => {
    setEntry(propsEntry);
  }, [propsEntry]);

  // Functions
  const currentEntryDomRef = useRef<HTMLDivElement | null>(null);
  const setRowElement = useCallback((element: HTMLDivElement | null) => {
    currentEntryDomRef.current = element;
    if (element) onRowMount?.(propsEntry, element);
  }, [propsEntry, onRowMount]);
  const editableFileNameRef = useRef<EditableFileNameRef>(null);

  const initialize = useCallback(async (e: Entry) => {
    setInitializing(true);
    setLoadError(undefined);
    // console.trace();

    if (!e.root.directoryPage) e.path = standardizePath(e.path)!;
    log("Initializing", e);

    if (entryRef.current) {
      log("Disposing previous entry", entryRef.current);
      await entryRef.current.dispose();
    }
    if (!mountedRef.current) return;

    entryRef.current = e;

    entryRef.current.ref = {
      fitExpandedFolders,
      select: (selected) => {
        if (entryRef.current?.selected != selected) {
          entryRef.current.selected = selected;
          if (selected) {
            log("Focus");
            currentEntryDomRef.current?.focus({ preventScroll: true });
          }
          forceUpdate();
        }
      },
      get dom() {
        return domRef.current;
      },
      forceUpdate,
      renderChildren,
      get filteredChildren(): Entry[] {
        return entryRef.current.filteredChildren;
      },
      expand: expand,
      collapse: collapse,
      scrollTo: (path: string) => {
        const row = entryRef.current.filteredChildren.findIndex((e) => e.path == path);

        log("scrolling to", path, row, virtualListRef.current);
        virtualListRef.current?.scrollToRow(row);
      },
      setLoading: (value) => {
        if (mountedRef.current) setLoading(value);
      },
      playFirstFile: () => playFirstFile(e),
      beginRename: () => editableFileNameRef.current?.beginRename(),
    };
    boundRef.current = e.ref;
    e.recalculateChildrenWidth();

    log(
      "initializing, status: ",
      EntryStatus[entryRef.current.status],
      "expanded:",
      entryRef.current.expanded,
      `children size:${entryRef.current.childrenWidth}x${entryRef.current.childrenHeight}`,
      "filtered children",
      entryRef.current.filteredChildren,
    );

    try {
      if (e.isRoot && e.expanded) {
        // A NAS watcher can take much longer than listing one directory. Load the
        // listing in parallel so it appears without waiting for watcher setup.
        const watcherSetup = e
          .initialize()
          .catch((cause) => log("Failed to initialize watcher", cause));

        await expand();
        if (mountedRef.current) setInitializing(false);
        await watcherSetup;
      } else {
        await e.initialize();
        if (e.expanded) {
          const rendered = await expand();

          if (!rendered) e.renderChildren();
        }
      }
      if (!e.recalculateChildrenWidth()) forceUpdate();
    } catch (cause) {
      if (mountedRef.current) {
        setLoadError(
          cause instanceof Error ? cause.message : t("fileExplorer.directory.loadFailed"),
        );
      }
      log("Failed to initialize entry", cause);
    } finally {
      if (mountedRef.current) setInitializing(false);
    }
    log("Initialized");
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    // Floating promise — nothing awaits an effect body, so an unhandled rejection here is
    // reported as a crash. initialize() talks to the backend and touches the DOM after
    // awaiting, both of which can fail on unmount or while the service is going down.
    initialize(entry).catch((e) => log("Failed to initialize entry", e));

    // Debounced resize handler to prevent excessive re-renders
    const resizeObserver = new ResizeObserver(() => {
      clearTimeout(resizeDebounceRef.current);
      resizeDebounceRef.current = setTimeout(() => {
        if (domRef.current) {
          log("Size changed", domRef.current, domRef.current?.clientWidth);
          entryRef.current.childrenWidth =
            domRef.current!.clientWidth - (entryRef.current.isRoot ? 0 : ChildrenIndent);
          // Expanded rows depend on the viewport height. Invalidate cached offsets on resize.
          if (entryRef.current.root.ref?.fitExpandedFolders)
            virtualListRef.current?.recomputeRowHeights(0);
          forceUpdate();
        }
      }, RESIZE_DEBOUNCE_MS);
    });

    resizeObserver.observe(domRef.current!);

    return () => {
      mountedRef.current = false;
      childrenRequest.current?.abort();
      if (entryRef.current.ref === boundRef.current) entryRef.current.ref = undefined;
      entryRef.current.dispose().catch((cause) => log("Failed to dispose entry", cause));
      clearTimeout(resizeDebounceRef.current);
      resizeObserver.disconnect();
    };
  }, []);

  useUpdateEffect(() => {
    // log('1234567890');
    initialize(entry).catch((e) => log("Failed to initialize entry", e));
  }, [entry]);

  // Shallow compare for style objects (faster than deep-diff)
  const shallowStyleEqual = useCallback((a: any, b: any): boolean => {
    if (a === b) return true;
    if (!a || !b) return false;
    const keysA = Object.keys(a).filter((k) => k !== "id");
    const keysB = Object.keys(b).filter((k) => k !== "id");

    if (keysA.length !== keysB.length) return false;

    return keysA.every((key) => a[key] === b[key]);
  }, []);

  const virtualListRowHeightCallback = useCallback(
    ({ index }: { index: number }) => {
      const child = entryRef.current.filteredChildren[index];

      if (child) {
        const h = child.totalHeight;

        log(
          `[VirtualListRowHeight] Getting row height of [${child?.name}]:${h}, with children height:[${child.childrenHeight}]`,
        );

        return h;
      } else {
        log(`[VirtualListRowHeight] Getting row height of [${index}]:Unknown`);

        return 0;
      }
    },
    [childrenVersion, log],
  );

  const virtualListRowRendererCallback = useCallback(
    ({
      index,
      style,
    }: {
      index: number;
      style: any;
      isVisible?: boolean;
      isScrolling?: boolean;
    }) => {
      if (entryRef.current.filteredChildren.length <= index) {
        log(
          `[VirtualListRowRenderer] Rendering a child with overflow index: ${index} >= count of children: ${entryRef.current.filteredChildren.length}, ignoring`,
        );

        return;
      }
      const e = entryRef.current.filteredChildren[index];

      log(
        `[VirtualListRowRenderer]Rendering children row:[${e.name}]`,
        `height:[${style.height}]`,
        `children height:[${e.childrenHeight}]`,
        "status:",
        EntryStatus[e.status],
      );

      // Supplied files have one fixed-height action. Only directories need the
      // recursive entry lifecycle, children viewport and resize observers.
      if (onActivateFile && !e.isDirectoryOrDrive) {
        return (
          <DirectoryEntryButton
            key={e.id}
            endContent={renderFileOverlay?.(e.path)}
            expanded={false}
            fileActionIcon={fileActionIcon}
            isDirectory={false}
            name={e.name}
            path={e.path}
            style={style}
            onPress={() => onActivateFile(e.path)}
          />
        );
      }
      // Preserve the style identity for recursively rendered rows.
      const prevStyle = childrenStylesRef.current[e.path];
      if (!shallowStyleEqual(prevStyle, style)) {
        childrenStylesRef.current[e.path] = { ...style, id: uuidv4() };
      }
      return (
        <MemoFileExplorerEntry
          key={e.id}
          afterPlayedFirstFile={afterPlayedFirstFile}
          onActivateFile={onActivateFile}
          fileActionIcon={fileActionIcon}
          renderFileOverlay={renderFileOverlay}
          capabilities={capabilities}
          entry={e}
          expandable={expandable}
          onRowMount={onRowMount}
          filter={filter}
          getEntryBadges={getEntryBadges} getEntryDropProps={getEntryDropProps}
          getEntryHighlight={getEntryHighlight} onInspectEntry={onInspectEntry}
          renderAfterName={renderAfterName}
          renderBeforeRightOperations={renderBeforeRightOperations}
          style={childrenStylesRef.current[e.path]}
          switchSelective={switchSelective}
          onContextMenu={onContextMenu}
          onDoubleClick={onDoubleClick}
          onEnterDirectory={onEnterDirectory}
          onLoadFail={onLoadFail}
        />
      );
    },
    [
      childrenVersion,
      expandable,
      onRowMount,
      onDoubleClick,
      renderAfterName,
      renderBeforeRightOperations,
      getEntryBadges, getEntryHighlight, getEntryDropProps, onInspectEntry,
      shallowStyleEqual,
      log,
      afterPlayedFirstFile,
      onActivateFile,
      fileActionIcon,
      renderFileOverlay,
      capabilities,
      filter,
      switchSelective,
      onContextMenu,
      onEnterDirectory,
      onLoadFail,
    ],
  );

  const domCallback = useCallback((node?: HTMLElement | null) => {
    domRef.current = node!;
    if (node) {
      // resize();
    }
  }, []);

  const virtualListRef = useRef<List | null>(null);
  const lastListInstance = useRef<List | null>(null);
  const listScrollTop = useRef(0);

  /**
   * Height of only one row will cause the full-re-rendering of the list, so we do not need to render a specific child.
   */
  const renderChildren = useCallback(() => {
    if (!mountedRef.current) return;
    log("Rendering children", entryRef.current, entryRef.current.filteredChildren);

    pendingRenderingRef.current = true;

    // Increment version to trigger useCallback updates
    setChildrenVersion((v) => v + 1);

    // Clean up style cache for entries that are no longer in the children list
    const currentPaths = new Set(entryRef.current.filteredChildren.map((c) => c.path));

    for (const path of Object.keys(childrenStylesRef.current)) {
      if (!currentPaths.has(path)) {
        delete childrenStylesRef.current[path];
      }
    }

    if (domRef.current?.parentElement) {
      const newWidth =
        domRef.current.parentElement.clientWidth - (entryRef.current.isRoot ? 0 : ChildrenIndent);
      const newHeight = entryRef.current.childrenHeight;

      log(`Recalculated children size: ${newWidth}x${newHeight}`);

      // react-virtualized invalidates all offsets from this index onward.
      virtualListRef.current?.recomputeRowHeights(0);

      forceUpdate();
    }

    if (entryRef.current.filteredChildren.length == 0) {
      triggerChildrenLoaded();
    }
  }, [log]);

  useEffect(() => {
    contentHeightChanged.current?.(entryRef.current.filteredChildren.reduce((height, child) => height + child.totalHeight, 0));
  }, [entry, childrenVersion, loading, initializing]);

  useEffect(() => {
    if (externalChildren && entry.children) onChildrenLoaded?.(entry);
  }, [entry, childrenVersion, externalChildren]);

  const collapse = useCallback(() => {
    if (entryRef.current.expanded) {
      entryRef.current.expanded = false;
      entryRef.current.renderChildren();
    }
  }, []);

  /**
   *
   * @param refresh
   * @return rendered
   */
  const expand = useCallback(
    async (refresh: boolean = false): Promise<boolean> => {
      if (!entryRef.current.expandable) {
        return false;
      }
      if (refresh) {
        entryRef.current.clearChildren();
        log("Clear children");
      }
      if (!entryRef.current.expanded || !entryRef.current.children) {
        if (!entryRef.current.children) {
          if (loadingChildrenRef.current) {
            return false;
          }
          loadingChildrenRef.current = true;
          setLoading(true);
          setLoadError(undefined);
          try {
            const requestedEntry = entryRef.current;
            const source = requestedEntry.root.directoryPage;
            if (source) {
              const controller = new AbortController();
              childrenRequest.current = controller;
              const listing = await source.loadChildren(requestedEntry.path, controller.signal);
              if (!mountedRef.current || entryRef.current !== requestedEntry || controller.signal.aborted)
                return false;
              // A large directory has its own pagination controls when entered. Never
              // silently show an incomplete subtree as the contents of the directory.
              if (listing.childCount > listing.entries.length) {
                if (!source.onNavigate) throw new Error(t("fileExplorer.directory.loadFailed"));
                source.onNavigate(requestedEntry.path);
                return false;
              }
              requestedEntry.children = pageChildren(requestedEntry, listing.entries);
            } else {
              // @ts-ignore
              const rsp = await BApi.file.getChildrenIwFsInfo(
                {
                  root: entryRef.current.path,
                  showHiddenFiles: entryRef.current.root?.showHiddenFiles,
                },
                { showErrorToast: () => false },
              );

              if (!mountedRef.current || entryRef.current !== requestedEntry) return false;

              log(`Loaded ${rsp.data?.entries?.length} children`);
              if (rsp.code) {
                setLoadError(rsp.message || t("fileExplorer.directory.loadFailed"));
                onLoadFail(rsp, entryRef.current);

                return false;
              }
              if (rsp.data) {
                const { entries = [] } = rsp.data || {};

                // @ts-ignore
                entryRef.current.children = entries!.map(
                  (e) =>
                    new Entry({
                      ...e,
                      parent: entryRef.current,
                      properties: entryRef.current.properties,
                    }),
                );
              }
            }
          } catch (cause) {
            if (mountedRef.current)
              setLoadError(
                cause instanceof Error ? cause.message : t("fileExplorer.directory.loadFailed"),
              );

            return false;
          } finally {
            loadingChildrenRef.current = false;
            if (mountedRef.current) setLoading(false);
          }
        }
        entryRef.current.expanded = true;
        entryRef.current.expireFilteredChildren();
        entryRef.current.renderChildren();

        return true;
      }

      return false;
    },
    [log, onLoadFail],
  );

  const triggerChildrenLoaded = useCallback(() => {
    if (!mountedRef.current) return;
    log("Trigger onChildrenLoaded", entryRef.current);
    onChildrenLoaded?.(entryRef.current);
  }, []);

  useUpdateEffect(() => {
    entryRef.current.root.patchFilter(filter);
    forceUpdate();
  }, [filter]);

  const renderTaskError = useCallback(() => {
    const task = entryRef.current.task && localizeBTask(entryRef.current.task, i18n.language);

    if (task && (task.error || task.status === BTaskStatus.Error)) {
      const text = `${task.name}: ${task.error || task.briefError || task.message || t("common.label.error")}`;

      return (
        <Button
          color={"danger"}
          isIconOnly={!task.briefError}
          size={"sm"}
          variant={"light"}
          onPress={() => {
            createPortal(Modal, {
              defaultVisible: true,
              size: "xl",
              title: t<string>("common.label.error"),
              children: <pre className="whitespace-pre-wrap break-words">{text}</pre>,
            });
          }}
        >
          <CloseCircleOutlined className={"text-base"} />
          {task.briefError}
        </Button>
      );
    }

    return;
  }, [createPortal, t, i18n.language]);

  // log('Rendering', 'children width', entryRef.current.childrenWidth, domRef.current?.clientWidth, domRef.current, entryRef.current);
  // log(132132321, entryRef.current.task);
  // {entryRef.current.expanded &&
  //   (entryRef.current.filteredChildren?.length > 0 ? (
  //     <div className={`entry-children ${entryRef.current.isRoot ? "root" : ""}`}>
  //       {entryRef.current.childrenHeight > 0 && (
  // log('entryRef.current.expanded', entryRef.current.expanded);
  // log('entryRef.current.filteredChildren?.length', entryRef.current.filteredChildren?.length);
  // log('entryRef.current.childrenHeight', entryRef.current.childrenHeight);
  // log('entryRef.current.children', entryRef.current.children);
  // log('entryRef.current.childrenWidth', entryRef.current.childrenWidth);
  // log('entryRef.current.isRoot', entryRef.current.isRoot);
  // log('domRef.current.clientWidth', domRef.current?.clientWidth);

  const count = entry.type !== IwFsType.Invalid && entry.isDirectoryOrDrive &&
    entry.properties.includes(EntryProperty.ChildrenCount) ? entry.childrenCount : undefined;
  const bytes = entry.type !== IwFsType.Invalid && entry.properties.includes(EntryProperty.Size) ?
    entry.size : undefined;
  const size = bytes != null && Number.isFinite(bytes) && bytes >= 0 ? humanFileSize(bytes, false) : undefined;
  const displayEntry = thumbnailEntry(entry);
  const badges = !entry.isRoot && !entry.passive ? getEntryBadges?.(displayEntry) : undefined;
  const highlight = !entry.isRoot && getEntryHighlight?.(displayEntry);
  const drop = !entry.isRoot && !entry.passive ? entryDropHandlers(getEntryDropProps?.(displayEntry)) : undefined;
  const rowWidth = entry.parent?.childrenWidth;
  const useOverflow = rowWidth != null && rowWidth > 0 && rowWidth <= 560 &&
    !entry.passive && capabilities?.some(c =>
      ["play", "play-first-file", "decompress", "move", "wrap", "extract", "create-directory"].includes(c));
  const operationButtons = !entry.passive && (
    <>
      <div className="entry-inline-operations">
        {((entry.childrenCount ?? 0) > 0 || !entry.isDirectoryOrDrive) &&
          capabilities?.includes("play-first-file") && (
            <Tooltip content={t<string>("fileExplorer.tip.quickPreviewUsingDefaultApp")}>
              <OperationButton
                isIconOnly
                aria-label={t("fileExplorer.tip.quickPreviewUsingDefaultApp")}
                onClick={async (e) => {
                  e.stopPropagation();
                  void playFirstFile(entry);
                }}
              >
                <FiPlayCircle aria-hidden />
              </OperationButton>
            </Tooltip>
          )}
        {capabilities?.includes("play") && (
          <Tooltip content={t<string>("fileExplorer.tip.openInMediaPlayer")}>
            <OperationButton
              isIconOnly
              aria-label={t("fileExplorer.tip.openInMediaPlayer")}
              onPress={(e) => {
                play(entryRef.current);
              }}
            >
              <LuListVideo aria-hidden />
            </OperationButton>
          </Tooltip>
        )}
        <TailingOperations
          capabilities={capabilities}
          entry={entry}
          onEnterDirectory={onEnterDirectory}
        />
      </div>
      <div className="entry-right-operations">
        <RightOperations capabilities={capabilities} entry={entry} />
      </div>
    </>
  );

  return (
    <div
      ref={domCallback}
      className={`tree-entry flex flex-col select-none outline-none ${entryRef.current.isRoot ? "h-full" : ""}`}
      style={propsStyle}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if ((e.target as Element).closest("button, input, [data-row-actions]")) return;
        log("Double clicked", entryRef.current);
        onDoubleClick?.(e, entryRef.current);
      }}
    >
      {!entryRef.current.isRoot && onActivateFile && (
        <DirectoryEntryButton
          endContent={!entry.isDirectoryOrDrive ? renderFileOverlay?.(entry.path) : undefined}
          expanded={entry.expanded}
          fileActionIcon={fileActionIcon}
          fileCount={entry.fileCount}
          isDirectory={entry.isDirectoryOrDrive}
          name={entry.name}
          path={entry.path}
          onPress={() => {
            if (!entry.isDirectoryOrDrive) onActivateFile(entry.path);
            else if (entry.expanded) collapse();
            else void expand();
          }}
        />
      )}
      {!entryRef.current.isRoot && !onActivateFile && (
        <div
          className="entry-main-container relative w-full shrink-0 border-b border-[var(--theme-file-processor-entry-divider)]"
          style={{ height: MainLineHeight, minHeight: MainLineHeight, maxHeight: MainLineHeight }}
          role="presentation"
          onClick={event => event.stopPropagation()}
        >
          {entryRef.current.type == IwFsType.Invalid && (
            <div className="absolute inset-0 z-[2] cursor-not-allowed bg-red-700/10 backdrop-blur-[1px]" />
          )}
          {entryRef.current.task && <TaskOverlay task={entryRef.current.task} />}
          <div
            ref={setRowElement}
            data-entry-path={entry.path}
            data-highlighted={highlight || undefined}
            aria-pressed={entry.selected}
            className={`entry-main entry-keydown-listener flex items-center relative mx-0.5 rounded-md border-l-2 border-l-transparent ${entry.selected ? "selected" : ""} ${isDragOver ? "bg-primary/20 border-l-primary" : ""} ${clipboardStore.paths.includes(entry.path) ? (clipboardStore.mode === "cut" ? "opacity-50 border-l-warning" : "border-l-success") : ""}`}
            draggable={
              !!capabilities?.includes("move") &&
              !entryRef.current.isDrive &&
              !entryRef.current.passive
            }
            role="button"
            tabIndex={0}
            onPointerDownCapture={event => { dragStartedOnBadge.current = isExplorerBadgeTarget(event.target); }}
            onMouseDownCapture={event => { dragStartedOnBadge.current = isExplorerBadgeTarget(event.target); }}
            onClick={() => {
              const r = !switchSelective || switchSelective(entryRef.current);

              log(
                `Trying ${entryRef.current?.selected ? "unselect" : "select"} ${entryRef.current?.name}, and get blocked: ${!r}`,
              );
              if (r) {
                entryRef.current.selected = !entryRef.current?.selected;
                forceUpdate();
              }
            }}
            onKeyDown={(e) => {
              if (isExplorerBadgeTarget(e.target)) return;
              if (e.key === "Enter" || e.key === " ") {
                if ((e.target as Element).closest("button, input, [data-row-actions]")) {
                  e.stopPropagation();
                  return;
                }
                e.preventDefault();
                const r = !switchSelective || switchSelective(entryRef.current);

                if (r) {
                  entryRef.current.selected = !entryRef.current?.selected;
                  forceUpdate();
                }
              }
            }}
            onContextMenu={(e) => {
              if (entryRef.current.passive) {
                e.preventDefault();
                e.stopPropagation();

                return;
              }
              if (!entryRef.current.selected) {
                if (!switchSelective || switchSelective(entryRef.current)) {
                  entryRef.current.selected = true;
                  forceUpdate();
                }
              }
              onContextMenu(e, entryRef.current);
            }}
            onDragEnter={drop?.onDragEnter}
            onDragLeave={e => {
              drop?.onDragLeave?.(e);
              setIsDragOver(false);
            }}
            onDragOver={(e) => {
              drop?.onDragOver?.(e);
              if (e.defaultPrevented) return;
              e.stopPropagation();
              if (
                capabilities?.includes("move") &&
                entryRef.current.isDirectoryOrDrive &&
                !entryRef.current.passive
              ) {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setIsDragOver(true);
              } else {
                e.dataTransfer.dropEffect = "none";
              }
            }}
            onDragStart={(e) => {
              e.stopPropagation();
              if (
                dragStartedOnBadge.current ||
                !capabilities?.includes("move") ||
                entryRef.current.isDrive ||
                entryRef.current.passive
              ) {
                e.preventDefault();
                return;
              }
              e.dataTransfer.setData("text/plain", JSON.stringify([entryRef.current.path]));
              e.dataTransfer.effectAllowed = "copyMove";
            }}
            onDrop={(e) => {
              drop?.onDrop?.(e);
              if (e.defaultPrevented) return;
              e.preventDefault();
              e.stopPropagation();
              setIsDragOver(false);
              // Read-only explorers and pickers must reject externally supplied drag payloads too.
              if (
                !capabilities?.includes("move") ||
                !entryRef.current.isDirectoryOrDrive ||
                entryRef.current.passive
              )
                return;
              try {
                const paths: unknown = JSON.parse(e.dataTransfer.getData("text/plain"));

                if (
                  Array.isArray(paths) &&
                  paths.length > 0 &&
                  paths.every((path) => typeof path === "string" && path.trim().length > 0)
                ) {
                  BApi.file
                    .moveEntries({
                      destDir: entryRef.current.path,
                      entryPaths: paths,
                    })
                    .then(() => {
                      toast.success(
                        t<string>("fileExplorer.success.movedItems", { count: paths.length }),
                      );
                    })
                    .catch((err) => {
                      toast.danger(t<string>("fileExplorer.error.failedToMoveItems"));
                      log("Move entries failed", err);
                    });
                }
              } catch (err) {
                // Invalid drag data - log for debugging
                log("Invalid drag data", err);
              }
            }}
          >
            <div className={`entry-name-block flex min-w-0 flex-1 items-center text-sm ${entry.passive ? "opacity-60" : entry.isDirectoryOrDrive ? "font-medium" : "font-normal"}`}>
              <LeftIcon entry={entry} expandable={expandable} loading={loading} />
              <span className="mr-1.5 flex w-5 shrink-0 justify-center">
                <FileSystemEntryIcon
                  expanded={entry.expanded}
                  metadataOnly={!!entry.root.directoryPage}
                  path={entry.path}
                  size={entry.isDirectoryOrDrive ? 18 : 16}
                  type={entry.isDirectoryOrDrive ? IconType.Directory : IconType.Dynamic}
                />
              </span>
              <EditableFileName
                ref={editableFileNameRef}
                disabled={
                  entry.isDrive ||
                  entry.passive ||
                  !capabilities?.includes("rename") ||
                  entry.status == EntryStatus.Error
                }
                displayName={storageRootLabel}
                isDirectory={entry.isDirectoryOrDrive}
                name={entry.name}
                path={entry.path}
              />
              {highlight && <span className="explorer-list-highlight">{highlight}</span>}
              {badges && <EntryBadges entry={displayEntry} badges={badges} onInspectEntry={onInspectEntry} />}
              {renderAfterName && (
                <div role="presentation" className="entry-decoration" onClick={e => e.stopPropagation()}
                  onContextMenu={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
                  onKeyDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>
                  {renderAfterName(entry)}
                </div>
              )}
            </div>
            {renderTaskError()}
            {renderBeforeRightOperations && (
              <div role="presentation" className="entry-decoration" onClick={e => e.stopPropagation()}
                onDoubleClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}
                onMouseDown={e => e.stopPropagation()}>
                {renderBeforeRightOperations(entry)}
              </div>
            )}
            {useOverflow ? (
              <Popover placement="bottom-end" trigger={
                <OperationButton isIconOnly aria-label={t("fileExplorer.row.actions", { name: entry.name })}>
                  <FiMoreHorizontal aria-hidden />
                </OperationButton>
              }>
                <div role="presentation" className="file-explorer-action-popover" data-row-actions=""
                  onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                  <div className="break-all px-2 py-1 text-xs text-default-500">{entry.path}</div>
                  {operationButtons}
                </div>
              </Popover>
            ) : (
              <div role="presentation" className="entry-operations" data-row-actions="" onClick={e => e.stopPropagation()}
                onDoubleClick={e => e.stopPropagation()}>
                {operationButtons}
              </div>
            )}
            {(count != null || size != null) && (
              <div className="entry-metadata">
                {count != null && <span>{t("fileExplorer.selection.total", { count })}</span>}
                {size != null && <span>{size}</span>}
              </div>
            )}
          </div>
        </div>
      )}
      {entryRef.current.expanded && !(externalChildren && entry.children) &&
        (entryRef.current.filteredChildren?.length > 0 ? (
          <div
            className={`children-container flex-1 overflow-hidden ${
              entryRef.current.isRoot
                ? ""
                : "pl-[7px] ml-[18px] border-l border-[var(--theme-file-processor-entry-divider)] hover:border-l-primary/50 transition-colors"
            }`}
          >
            {entryRef.current.childrenHeight > 0 && (
              <List
                ref={(r) => {
                  log("VirtualList ref", r);
                  virtualListRef.current = r;
                  if (r) {
                    if (lastListInstance.current !== r && listScrollTop.current > 0) {
                      r.scrollToPosition?.(listScrollTop.current);
                    }
                    lastListInstance.current = r;
                    if (pendingRenderingRef.current) {
                      pendingRenderingRef.current = false;
                      triggerChildrenLoaded();
                    }
                  }
                }}
                height={entryRef.current.childrenHeight}
                onScroll={({ scrollTop }) => { listScrollTop.current = scrollTop; }}
                estimatedRowSize={MainLineHeight}
                overscanRowCount={VIRTUAL_LIST_OVERSCAN_ROW_COUNT}
                renderHash={hashRef.current}
                rowCount={entryRef.current.filteredChildren.length}
                rowHeight={virtualListRowHeightCallback}
                rowRenderer={virtualListRowRendererCallback}
                width={entryRef.current.childrenWidth}
              />
            )}
          </div>
        ) : loading || initializing ? (
          <div className="flex justify-center items-center gap-2 py-2" role="status">
            <Spinner size={"sm"} />
            <span className="text-sm text-default-500">{t("fileExplorer.directory.loading")}</span>
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center gap-2 p-3 text-sm text-danger" role="alert">
            <p>{t("fileExplorer.directory.loadFailed")}</p>
            <p className="break-all text-xs">{loadError}</p>
            <ActionButton size="sm" onPress={() => void expand(true)}>
              {t("fileExplorer.storage.retry")}
            </ActionButton>
          </div>
        ) : (
          <div
            className={
              entryRef.current.isRoot
                ? "flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 py-8 text-center"
                : "flex items-center justify-center gap-2 py-2 text-sm text-default-500"
            }
          >
            <div
              aria-hidden
              className={
                entryRef.current.isRoot
                  ? "flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-default-100 text-2xl text-default-400"
                  : "text-base text-default-400"
              }
            >
              <FolderOpenOutlined />
            </div>
            <div className={entryRef.current.isRoot ? "max-w-xs space-y-1.5" : undefined}>
              <p
                className={
                  entryRef.current.isRoot ? "text-sm font-medium text-default-600" : undefined
                }
              >
                {t<string>(
                  entryRef.current.root.filter.keyword
                    ? "fileExplorer.empty.filteredTitle"
                    : "fileExplorer.empty.noContent",
                )}
              </p>
              {entryRef.current.isRoot && (
                <p className="text-xs leading-relaxed text-default-400">
                  {t<string>(
                    entryRef.current.root.filter.keyword
                      ? "fileExplorer.empty.filteredDescription"
                      : "fileExplorer.empty.description",
                  )}
                </p>
              )}
            </div>
          </div>
        ))}
    </div>
  );
};
const MemoFileExplorerEntry = React.memo(FileExplorerEntry);

export default MemoFileExplorerEntry;
