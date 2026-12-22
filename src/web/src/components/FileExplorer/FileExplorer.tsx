"use client";

import "./CompactExplorer.scss";

import type { FileExplorerEntryProps } from "./FileExplorerEntry";
import type { ExplorerEntry, ExplorerPresentation } from "./entryPresentation";
import { isExplorerBadgeTarget } from "./entryPresentation";
import type { Capability } from "./models";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useDebounce, useUpdate, useUpdateEffect } from "react-use";
import {
  ArrowLeftOutlined,
  ArrowUpOutlined,
  CloseOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  HomeOutlined,
  MoreOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { ControlledMenu, useMenuState } from "@szhsin/react-menu";
import _ from "lodash";

import { pageChildren, type ExplorerDirectoryPage, type ExplorerDirectorySource } from "@/core/models/FileExplorer/DirectoryPage";
import EventListener, { SelectionMode } from "./components/EventListener";
import ContextMenu from "./components/ContextMenu";
import { FileSystemTreeEntryCapabilityMap } from "./models";
import { adjacentTreeEntry, canDeleteEntry } from "./utils";
import Shortcuts from "./components/Shortcuts";
import ExplorerWorkspace from "./components/ExplorerWorkspace";
import ExplorerViewMenu from "./components/ExplorerViewMenu";
import FileExplorerEntry from "./FileExplorerEntry";
import DeleteConfirmationModal from "./components/DeleteConfirmationModal";
import WrapModal from "./components/WrapModal";
import ExtractModal from "./components/ExtractModal";
import ThumbnailBrowser, { type ThumbnailEntry } from "./components/ThumbnailBrowser";
import useExplorerView, { type ExplorerView, type ExplorerViewContext } from "./useExplorerView";
import { thumbnailChildren, thumbnailEntry } from "./thumbnailSource";
import RenameEntryModal from "./components/RenameEntryModal";
import useExplorerPlayback from "./useExplorerPlayback";

import { Entry, EntryStatus, MainLineHeight } from "@/core/models/FileExplorer/Entry";
import { ExtensionMediaTypes, IwFsType, MediaType } from "@/sdk/constants";
import BApi from "@/sdk/BApi";
import { buildLogger, getStandardParentPath, standardizePath } from "@/components/utils";
import { useFileExplorerClipboardStore } from "@/stores/fileExplorerClipboard";
import { useFileSystemOptionsStore } from "@/stores/options";
import RootEntry from "@/core/models/FileExplorer/RootEntry";
import { Button as ActionButton } from "@/components/bakaui-next";
import { Button, Chip, Input, Tooltip, toast } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import FolderSelector from "@/components/FolderSelector";
import { useIsRemoteClient, useUserSideActionsRunHere } from "@/stores/remoteAccess";
import { hasKeyboardModifier, isPrimaryModifierPressed, matchesPrimaryShortcut } from "@/core/keyboard";
import {
  useUserStorageStore,
  isInsideStorageRoots,
  storageError,
  validateUserStoragePaths,
} from "@/stores/userStorage";

export type FileExplorerProps = ExplorerPresentation & {
  defaultView?: ExplorerView;
  /** Show folders as full preview cards in the thumbnail view. */
  folderThumbnails?: boolean;
  getThumbnailUrl?: (path: string) => string | null | undefined;
  /** Opt-in page layout; shared folder pickers retain their existing presentation. */
  appearance?: "default" | "compact";
  /** Opt-in inline preview: fit visible rows up to this list height (px). Default fills its parent. */
  maxContentHeight?: number;
  toolbarContent?: React.ReactNode;
  locationNotice?: React.ReactNode;
  rootPath?: string;
  /**
   * Multi-root mode: render these paths as the top-level entries of a virtual, pathless root,
   * grouped under passive parent-directory rows so same-named folders stay distinguishable.
   * The virtual root skips the server-side filesystem watcher entirely, so multiple explorers
   * can coexist. Navigating (address bar, Enter) still switches to a single-root view; going
   * "back" restores the virtual root.
   */
  rootPaths?: string[];
  /**
   * Render the shortcuts panel and attach the window-level keyboard/mouse listeners.
   * Turn off for pure pickers (e.g. the move-destination modal) where global key handling
   * (copy/cut/paste, delete, navigation) is unwanted.
   */
  keyboard?: boolean;
  /** false: recorded/on-demand view; poll: independent live view without taking over the server watcher. */
  watchChanges?: boolean | "poll";
  onSelected?: (entries: Entry[]) => any;
  selectable: "disabled" | "single" | "multiple";
  defaultSelectedPath?: string;
  onInitialized?: (path?: string) => any;
  onNavigationStart?: () => void;
  /** Optional host scope, checked before loading a different working directory. */
  canNavigateToPath?: (path?: string) => boolean;
  onDoubleClick?: (event: React.MouseEvent<any>, entry: Entry) => boolean;
  afterPlayedFirstFile?: (entry: Entry) => any;
  renderExtraContextMenuItems?: (entries: Entry[]) => React.ReactNode;
} & Pick<
  FileExplorerEntryProps,
  "capabilities" | "expandable" | "filter" | "renderAfterName" | "renderBeforeRightOperations"
>;

const log = buildLogger("FileExplorer");

function isImageEntry(entry: Entry) {
  const extension = entry.name.match(/\.[^./\\]+$/)?.[0].toLowerCase();
  return entry.type === IwFsType.Image || (extension && ExtensionMediaTypes[extension] === MediaType.Image);
}

export type FileExplorerRef = {
  root?: Entry;
  /** Deselect everything, notifying onSelected — e.g. after a host rejects a selection. */
  clearSelection: () => void;
};

type FileActivationProps = Pick<
  FileExplorerEntryProps,
  "onActivateFile" | "fileActionIcon" | "renderFileOverlay"
>;
type SourceProps = FileActivationProps & {
  directoryPage?: ExplorerDirectorySource;
  rememberView?: boolean;
  viewContext?: ExplorerViewContext;
  view?: ExplorerView;
  onViewChange?: (view: ExplorerView) => void;
  hideViewMenu?: boolean;
};

const FilesystemExplorer = forwardRef<FileExplorerRef, FileExplorerProps & SourceProps>(
  (
    {
      rootPath,
      defaultView = "list",
      appearance = "default",
      fitExpandedFolders,
      maxContentHeight,
      directoryPage: suppliedPage,
      rememberView,
      viewContext = "filesystem",
      view: controlledView,
      onViewChange,
      hideViewMenu = false,
      folderThumbnails,
      onActivateFile,
      fileActionIcon,
      renderFileOverlay,
      getThumbnailUrl,
      toolbarContent,
      locationNotice,
      rootPaths,
      keyboard = true,
      watchChanges = true,
      onDoubleClick,
      filter,
      onSelected,
      selectable,
      onInitialized,
      onNavigationStart,
      canNavigateToPath,
      defaultSelectedPath,
      expandable = true,
      capabilities,
      afterPlayedFirstFile,
      renderAfterName,
      renderBeforeRightOperations,
      renderExtraContextMenuItems,
      getEntryBadges, getEntryDropProps, getEntryHighlight, renderInspector, inspectorLabel, inspectorModalProps,
    },
    ref,
  ) => {
    const { t } = useTranslation();
    const viewState = useExplorerView(viewContext, defaultView, rememberView);
    const activeView = controlledView ?? viewState.view;
    const gridMounted = viewState.gridMounted || activeView === "grid";
    const view = {
      ...viewState,
      view: activeView,
      gridMounted,
      update: (patch: Partial<{ view: ExplorerView; size: number }>) => {
        if (patch.view && onViewChange) onViewChange(patch.view);
        viewState.update(patch);
      },
    };
    const grid = view.view === "grid";
    const [inspectorOpen, setInspectorOpen] = useState(false);
    const playback = useExplorerPlayback(capabilities, afterPlayedFirstFile);
    const [openedPage, setOpenedPage] = useState<{ source: ExplorerDirectorySource; page: ExplorerDirectorySource }>();
    const pageRequest = useRef<AbortController>();
    useEffect(() => () => pageRequest.current?.abort(), [suppliedPage]);
    const directoryPage = openedPage && openedPage.source === suppliedPage ? openedPage.page : suppliedPage;
    const compact = appearance === "compact";
    const forceUpdate = useUpdate();
    const { createPortal } = useBakabaseContext();

    // Asks about files, not about actions: this explorer browses whichever machine
    // holds them, and in every flavour but the all-in-one that is not this one.
    const filesAreElsewhere = useIsRemoteClient();
    const canRunNativeAction = useUserSideActionsRunHere();
    const storage = useUserStorageStore((state) => state.settings);
    const rootsError = useUserStorageStore((state) => state.error);
    const [navigationError, setNavigationError] = useState<string>();

    const initializedRootRef = useRef<RootEntry>();
    const keyboardScopeRef = useRef<HTMLDivElement>(null);
    const pendingKeyboardFocus = useRef<Entry>();
    const focusMountedRow = useCallback((entry: Entry, row: HTMLElement) => {
      if (pendingKeyboardFocus.current !== entry) return;
      pendingKeyboardFocus.current = undefined;
      // Scrolling the virtual list can mount the destination after this key event.
      if (document.activeElement === keyboardScopeRef.current)
        row.focus({ preventScroll: true });
    }, []);
    const initializeSeqRef = useRef(0);
    const acceptedRootRef = useRef<{ model: RootEntry; sequence: number }>();
    const onNavigationStartRef = useRef(onNavigationStart);
    const canNavigateToPathRef = useRef(canNavigateToPath);
    canNavigateToPathRef.current = canNavigateToPath;

    onNavigationStartRef.current = onNavigationStart;

    const rootPathsRef = useRef(rootPaths);

    rootPathsRef.current = rootPaths;

    const inputBlurHandlerRef = useRef<ReturnType<typeof setTimeout>>();

    const [filesystemRoot, setRoot] = useState<RootEntry>();
    const previousPage = useRef<RootEntry>();
    const root = useMemo(() => {
      if (!directoryPage) return filesystemRoot;
      const pageRoot = new RootEntry(directoryPage.directory, false, false, directoryPage);
      const previous = previousPage.current;
      pageRoot.children = pageChildren(pageRoot, directoryPage.entries,
        previous?.path === directoryPage.directory ? previous.nodeMap : undefined);
      pageRoot.expireFilteredChildren();
      return pageRoot;
    }, [filesystemRoot, directoryPage]);
    useEffect(() => { previousPage.current = root?.directoryPage ? root : undefined; }, [root]);
    const rootRef = useRef(root);
    const [contentHeight, setContentHeight] = useState<{ rootId: string; height: number }>();
    const fitContent = maxContentHeight != null && Number.isFinite(maxContentHeight) && maxContentHeight > 0;
    const renderedRootRef = useRef(root);
    const anchorRoot = useRef<RootEntry>();
    const gridNavigation = useRef(false);
    const [gridRootPath, setGridRootPath] = useState(rootPath ?? suppliedPage?.directory ?? "");

    renderedRootRef.current = root;
    const [inputValue, setInputValue] = useState(rootPath ?? "");

    const [selectedEntries, setSelectedEntries] = useState<Entry[]>([]);
    const selectedEntriesRef = useRef<Entry[]>(selectedEntries);

    const selectionModeRef = useRef<SelectionMode>(SelectionMode.Normal);
    const shiftSelectionStartRef = useRef<Entry>();
    const selectionsByDirectory = useRef(new Map<string, string[]>());

    // Use global store for clipboard state
    const clipboardStore = useFileExplorerClipboardStore();

    const fsOptions = useFileSystemOptionsStore((state) => state.data);
    const fsOptionsStore = useFileSystemOptionsStore();
    const showHiddenFiles = fsOptions?.showHiddenFiles ?? false;
    const showHiddenFilesRef = useRef(showHiddenFiles);
    const watchChangesRef = useRef(watchChanges);
    watchChangesRef.current = watchChanges;

    const defaultSelectedPathInitializedRef = useRef(false);

    const [historyRootPaths, setHistoryRootPaths] = useState<(string | undefined)[]>([]);
    const historyRootPathsRef = useRef(historyRootPaths);

    const [filterInputValue, setFilterInputValue] = useState<string>();
    const [debouncedFilterValue, setDebouncedFilterValue] = useState<string>();

    useDebounce(
      () => {
        setDebouncedFilterValue(filterInputValue);
      },
      300,
      [filterInputValue],
    );

    // Context menu
    const [menuProps, toggleMenu] = useMenuState();
    const [anchorPoint, setAnchorPoint] = useState({
      x: 0,
      y: 0,
    });

    const contextMenuEntryRef = useRef<Entry>();

    const onSelectedRef = useRef(onSelected);

    useUpdateEffect(() => {
      onSelectedRef.current = onSelected;
    }, [onSelected]);

    useUpdateEffect(() => {
      selectedEntriesRef.current = selectedEntries;
      log("Trigger onSelected", selectedEntriesRef.current);
      onSelectedRef.current?.(selectedEntriesRef.current);
    }, [selectedEntries]);

    const initialize = useCallback(async (path?: string, addToHistory: boolean = true) => {
      if (canNavigateToPathRef.current?.(path) === false) return;
      clearTimeout(inputBlurHandlerRef.current);
      // Each call supersedes any still-awaiting predecessor; a stale one must never setRoot
      // over a newer navigation.
      const seq = ++initializeSeqRef.current;
      onNavigationStartRef.current?.();
      const superseded = () => seq != initializeSeqRef.current;
      const acceptRoot = (model: RootEntry) => {
        acceptedRootRef.current = { model, sequence: seq };
        setRoot(model);
      };

      try {
        const policy = await useUserStorageStore.getState().load();

        if (superseded()) return;
        setNavigationError(undefined);
        if (path && policy.isRestricted) await validateUserStoragePaths([path]);
        if (superseded()) return;

        if (path == undefined && (rootPathsRef.current?.length ?? 0) > 0) {
          shiftSelectionStartRef.current = undefined;
          if (addToHistory && rootRef.current) {
            const history = historyRootPathsRef.current;

            if (history.length == 0 || history[history.length - 1] != rootRef.current.path) {
              setHistoryRootPaths([...history, rootRef.current.path]);
            }
          }

          const virtualRoot = new RootEntry(
            undefined,
            showHiddenFilesRef.current,
            watchChangesRef.current,
          );

          virtualRoot.children = [];

          const standardizedPaths = rootPathsRef
            .current!.map((p) => standardizePath(p))
            .filter((p): p is string => !!p);
          // Missing roots are silently skipped — a mark can point at an unplugged drive.
          const rsps = await Promise.all(
            standardizedPaths.map((p) =>
              BApi.file
                .getIwFsEntry({ path: p }, { showErrorToast: () => false })
                .catch(() => undefined),
            ),
          );

          if (superseded()) return;

          // Group the roots under passive parent-directory rows so same-named folders stay
          // distinguishable; roots without a resolvable parent (drive roots) sit directly
          // under the virtual root. `properties: []` suppresses the per-entry children-count
          // probe, which enumerates the whole directory server-side — the dominant cost of
          // opening this view on large libraries.
          const groups = new Map<string, Entry>();

          for (const rsp of rsps) {
            if (!rsp?.data?.path) continue;
            const parentPath = getStandardParentPath(rsp.data.path);
            let parent: Entry = virtualRoot;

            if (parentPath) {
              let group = groups.get(parentPath);

              if (!group) {
                group = new Entry({
                  path: parentPath,
                  name: parentPath,
                  type: IwFsType.Directory,
                  parent: virtualRoot,
                  children: [],
                  expanded: true,
                  passive: true,
                  properties: [],
                });
                groups.set(parentPath, group);
                virtualRoot.children.push(group);
              }
              parent = group;
            }

            const child = new Entry({ ...rsp.data, parent, properties: [] });

            if (parent == virtualRoot) {
              virtualRoot.children.push(child);
            } else {
              parent.children!.push(child);
            }
          }
          virtualRoot.children.sort((a, b) => a.name.localeCompare(b.name));
          for (const group of groups.values()) {
            group.children!.sort((a, b) => a.name.localeCompare(b.name));
            group.refreshFilteredChildren();
          }
          virtualRoot.refreshFilteredChildren();
          acceptRoot(virtualRoot);

          return;
        }

        let finalPath = standardizePath(path);

        if (finalPath != undefined && finalPath.length > 0) {
          const isFile = (await BApi.file.checkPathIsFile({ path: finalPath })).data;

          if (superseded()) return;

          if (isFile) {
            finalPath = getStandardParentPath(finalPath)!;
          }
        }
        shiftSelectionStartRef.current = undefined;

        if (addToHistory && rootRef.current) {
          const history = historyRootPathsRef.current;

          if (history.length == 0 || history[history.length - 1] != rootRef.current.path) {
            setHistoryRootPaths([...history, rootRef.current.path]);
          }
        }

        log("initialize", finalPath, historyRootPathsRef.current);

        const group = gridNavigation.current && finalPath && anchorRoot.current?.nodeMap[finalPath];
        const curated = group && group.passive && group.children;
        const nextRoot = new RootEntry(finalPath || undefined, showHiddenFilesRef.current,
          curated ? false : watchChangesRef.current);
        if (curated) {
          nextRoot.children = curated.map(child => new Entry({
            path: child.path, name: child.name, type: child.type, parent: nextRoot, properties: [],
          }));
          nextRoot.expireFilteredChildren();
        }
        acceptRoot(nextRoot);
      } catch (cause) {
        if (superseded()) return;
        setNavigationError(storageError(cause, t).message);
        if (!rootRef.current && useUserStorageStore.getState().settings)
          acceptRoot(new RootEntry(undefined, showHiddenFilesRef.current, watchChangesRef.current));
      }
    }, []);

    useEffect(() => {
      if (!directoryPage) initialize(rootPath);

      return () => {
        log("Disposing", rootRef);
        // Unmount cleanup cannot await, so a rejection here would surface as an unhandled
        // rejection. Teardown failing changes nothing we can act on.
        rootRef?.current?.dispose().catch((e) => log("Failed to dispose root entry", e));
        clearTimeout(inputBlurHandlerRef.current);
      };
    }, []);

    // Listen for rootPath changes from parent
    useUpdateEffect(() => {
      if (!directoryPage && standardizePath(rootPath) !== rootRef.current?.path) initialize(rootPath);
    }, [rootPath]);

    useUpdateEffect(() => {
      if (directoryPage) return;
      const current = rootRef.current;
      // The first initialization reads watchChangesRef. Permission checks completing
      // later only start/stop observation; they must not load the same directory again.
      if (current && !current.updateIndependentObservation(watchChanges))
        initialize(current.path, false);
    }, [watchChanges]);

    useUpdateEffect(() => {
      if (selectable !== "disabled") return;
      selectedEntriesRef.current.forEach(entry => entry.select(false));
      selectedEntriesRef.current = [];
      shiftSelectionStartRef.current = undefined;
      selectionModeRef.current = SelectionMode.Normal;
      contextMenuEntryRef.current = undefined;
      toggleMenu(false);
      setSelectedEntries([]);
    }, [selectable]);

    // Re-initialize when showHiddenFiles option changes
    useUpdateEffect(() => {
      showHiddenFilesRef.current = showHiddenFiles;
      if (!directoryPage && rootRef.current) {
        initialize(rootRef.current.path, false);
      }
    }, [showHiddenFiles]);

    useUpdateEffect(() => {
      if (rootRef.current && rootRef.current !== root) {
        // Entries belong to their root model. A navigation must not leave actions
        // targeting rows from the previous directory; expanding a child keeps this root.
        const samePage = !!directoryPage && rootRef.current.path === root?.path;
        const oldPaths = selectedEntriesRef.current.map(entry => entry.path);
        const restore = directoryPage ? (samePage ? oldPaths : selectionsByDirectory.current.get(root?.path ?? "")) : undefined;
        const next = restore?.flatMap(path => root?.nodeMap[path] ?? []) ?? [];
        selectedEntriesRef.current.forEach((entry) => entry.select(false));
        next.forEach(entry => entry.select(true));
        selectedEntriesRef.current = next;
        shiftSelectionStartRef.current = undefined;
        selectionModeRef.current = SelectionMode.Normal;
        contextMenuEntryRef.current = undefined;
        toggleMenu(false);
        setSelectedEntries(next);
      }
      setInputValue(root?.path ?? "");
      pendingKeyboardFocus.current = undefined;
      rootRef.current = root;
      log("root changed", root);
    }, [root]);

    useEffect(() => {
      if (!root) return;
      if (!anchorRoot.current || (!gridNavigation.current && !suppliedPage)) {
        anchorRoot.current = root;
        setGridRootPath(suppliedPage ? "" : root.path ?? "");
      }
      gridNavigation.current = false;
    }, [root, suppliedPage]);

    useUpdateEffect(() => {
      historyRootPathsRef.current = historyRootPaths;
    }, [historyRootPaths]);

    useImperativeHandle(ref, (): FileExplorerRef => {
      return {
        root,
        clearSelection: () => {
          for (const se of selectedEntriesRef.current) {
            se.select(false);
          }
          setSelectedEntries([]);
        },
      };
    }, [root]);

    const ignoreClickEvent = useCallback((target: HTMLElement | null) => {
      let e = target;

      while (e) {
        if (e.role == "dialog" || e.role == "menuitem") {
          return true;
        }
        e = e.parentElement;
      }

      return false;
    }, []);

    // Memoize filter object to prevent unnecessary re-renders
    // Must be before early return to maintain hooks order
    const search = directoryPage?.search;
    const onSearch = search?.onChange;
    useEffect(() => {
      onSearch?.(debouncedFilterValue ?? "");
    }, [onSearch, debouncedFilterValue]);
    const filterObj = useMemo(
      () => ({ ...filter, keyword: onSearch && directoryPage?.entries.length ? undefined : debouncedFilterValue ?? filter?.keyword }),
      [filter, onSearch, debouncedFilterValue, directoryPage?.entries.length],
    );

    useEffect(() => {
      if (!root) return;
      root.patchFilter(filterObj);
      // The model is mutable: applying a filter in the child only refreshes its rows.
      // Refresh this owner too so the toolbar reads the same filtered children.
      forceUpdate();
    }, [root, filterObj]);

    // Memoize switchSelective to prevent unnecessary re-renders
    // Must be before early return to maintain hooks order
    const switchSelective = useCallback(
      (e: Entry): boolean => {
        if (selectable == "disabled") {
          return false;
        }

        if (selectable == "single" || selectionModeRef.current == SelectionMode.Normal) {
          shiftSelectionStartRef.current = e;
          if (selectedEntriesRef.current.includes(e)) {
            if (selectedEntriesRef.current.length > 1) {
              for (const se of selectedEntriesRef.current.filter((x) => x != e)) {
                se.select(false);
              }
              setSelectedEntries([e]);

              return false;
            } else {
              setSelectedEntries([]);

              return true;
            }
          } else {
            for (const se of selectedEntriesRef.current) {
              se.select(false);
            }
            setSelectedEntries([e]);

            return true;
          }
        }

        switch (selectionModeRef.current) {
          case SelectionMode.Ctrl: {
            shiftSelectionStartRef.current = e;
            const newSelectedEntries = selectedEntriesRef.current.includes(e)
              ? selectedEntriesRef.current.filter((x) => x != e)
              : [...selectedEntriesRef.current, e];

            setSelectedEntries(newSelectedEntries);

            return true;
          }
          case SelectionMode.Shift: {
            shiftSelectionStartRef.current ??= e.parent?.filteredChildren[0] ?? e;
            let startParent = shiftSelectionStartRef.current.parent;
            const startParentSet = new Set<Entry>();

            while (startParent) {
              startParentSet.add(startParent);
              startParent = startParent.parent;
            }

            let endParent = e.parent;

            while (endParent) {
              if (startParentSet.has(endParent)) {
                break;
              }
              endParent = endParent.parent;
            }

            const buildPreorderTraversal = (entry: Entry, result: Entry[]) => {
              result.push(entry);
              if ((entry === endParent || !grid && entry.expanded) && entry.filteredChildren) {
                // The grid has separate folder and file sections even for an interleaved source.
                const children = grid ? [...entry.filteredChildren.filter(child => child.isDirectoryOrDrive),
                  ...entry.filteredChildren.filter(child => !child.isDirectoryOrDrive)] : entry.filteredChildren;
                for (const child of children) {
                  buildPreorderTraversal(child, result);
                }
              }
            };
            const preorderTraversal: Entry[] = [];

            if (endParent) buildPreorderTraversal(endParent, preorderTraversal);
            const startIdx = preorderTraversal.indexOf(shiftSelectionStartRef.current);
            const endIdx = preorderTraversal.indexOf(e);
            const hasVisibleAnchor = startIdx >= 0 && endIdx >= 0;
            // Filtering and live refreshes can remove the previous anchor. Start a
            // new range at this row instead of indexing a stale or detached entry.
            if (!hasVisibleAnchor) shiftSelectionStartRef.current = e;
            const newSelectedEntries = hasVisibleAnchor
              ? preorderTraversal.slice(Math.min(startIdx, endIdx), Math.max(startIdx, endIdx) + 1)
              : [e];

            for (const en of newSelectedEntries) {
              en.select(true);
            }

            for (const se of selectedEntriesRef.current) {
              if (!newSelectedEntries.includes(se)) {
                se.select(false);
              }
            }
            setSelectedEntries(newSelectedEntries);

            return false;
          }
        }

        return true;
      },
      [grid, selectable],
    );

    const filtered = root?.filteredChildren;
    const gridEntries = useMemo(() => view.gridMounted ? filtered?.map(thumbnailEntry) ?? [] : [],
      [filtered, view.gridMounted]);
    const loadThumbnailChildren = useCallback((path: string, signal: AbortSignal) => {
      const current = rootRef.current;
      if (!current || canNavigateToPathRef.current?.(path) === false) return Promise.resolve([]);
      return thumbnailChildren(path, signal, current, anchorRoot.current, suppliedPage);
    }, [suppliedPage]);
    const previewUrl = useCallback((row: ThumbnailEntry) => {
      const custom = getThumbnailUrl?.(row.path);
      if (suppliedPage || custom) return custom;
      const entry = rootRef.current?.nodeMap[row.path];
      // A loaded child may supply a cover without another filesystem listing.
      const image = entry?.isDirectoryOrDrive
        ? folderThumbnails && entry.children?.find(item => !item.isDirectoryOrDrive && isImageEntry(item))
        : entry && isImageEntry(entry) && entry;
      if (image) return BApi.tool.getThumbnailUrl({ path: image.path, w: 320, h: 320 });
    }, [getThumbnailUrl, suppliedPage, folderThumbnails]);

    const navigateGrid = async (path: string, event?: React.MouseEvent, addToHistory = true) => {
      if (!root || path === (root.path ?? "") || canNavigateToPath?.(path) === false) return;
      const clicked = root.nodeMap[path];
      if (event && clicked && onDoubleClick?.(event, clicked) === false) return;
      const previous = selectedEntries.map(item => item.path);
      if (!previous.length && event && clicked?.isDirectoryOrDrive && selectable !== "disabled") previous.push(path);
      selectionsByDirectory.current.set(root.path ?? "", previous);
      gridNavigation.current = !!suppliedPage || !gridRootPath || path === gridRootPath ||
        path.startsWith(gridRootPath.replace(/\/+$/, "") + "/");
      if (!suppliedPage) {
        await initialize(path || undefined, addToHistory);
        return;
      }
      if (suppliedPage.onNavigate) {
        suppliedPage.onNavigate(path);
        return;
      }
      pageRequest.current?.abort();
      const request = new AbortController();
      pageRequest.current = request;
      try {
        const entries = path === suppliedPage.directory ? suppliedPage.entries :
          (await suppliedPage.loadChildren(path, request.signal)).entries;
        if (request.signal.aborted) return;
        setNavigationError(undefined);
        setOpenedPage({ source: suppliedPage, page: { ...suppliedPage, directory: path, entries } });
      } catch (error) {
        if (!request.signal.aborted) setNavigationError(storageError(error, t).message);
      }
    };

    const inspectEntry = useCallback((target: ExplorerEntry) => {
      const entry = rootRef.current?.nodeMap[target.path];
      if (!entry) return;
      selectedEntriesRef.current.forEach(item => { if (item !== entry) item.select(false); });
      entry.select(true);
      selectedEntriesRef.current = [entry];
      setSelectedEntries([entry]);
      setInspectorOpen(true);
    }, []);

    if ((!directoryPage && !storage) || !root) {
      return (
        <div className="space-y-2 p-3 text-sm" role={rootsError ? "alert" : "status"}>
          {t(rootsError ? "fileExplorer.storage.loadFailed" : "fileExplorer.storage.loading")}
          {rootsError && (
            <ActionButton size="sm" onPress={() => void initialize(rootPath)}>
              {t("fileExplorer.storage.retry")}
            </ActionButton>
          )}
        </div>
      );
    }
    const parentPath = directoryPage
      ? directoryPage.parentDirectory ?? directoryPage.directory.split("/").slice(0, -1).join("/")
      : getStandardParentPath(root.path);
    const canGoToParent = directoryPage ? !!directoryPage.directory :
      parentPath !== undefined && !!storage && isInsideStorageRoots(parentPath, storage) &&
      canNavigateToPath?.(parentPath) !== false;
    const storageOverview = !directoryPage && storage?.isRestricted && !root.path && !rootPaths?.length;
    const enterDirectory = grid || directoryPage ? navigateGrid : initialize;

    const filteredChildrenCount = root.filteredChildren.length ?? 0;
    const childrenCount = root.childrenCount ?? 0;
    const clearDeletedSelection = () => {
      selectedEntriesRef.current.forEach((entry) => entry.select(false));
      selectedEntriesRef.current = [];
      setSelectedEntries([]);
    };
    const renameGridEntry = (entry: Entry) => {
      if (!capabilities?.includes("rename") || entry.isDrive || entry.passive || entry.type === IwFsType.Invalid) return;
      createPortal(RenameEntryModal, { entry, onRenamed: () => {
        clearDeletedSelection();
        root.expand(true);
      } });
    };
    const openContextMenu = (evt: React.MouseEvent, entry: Entry) => {
      evt.preventDefault();
      evt.stopPropagation();
      if (directoryPage || entry.passive) return;
      const rect = evt.currentTarget.getBoundingClientRect();
      setAnchorPoint({ x: evt.clientX || rect.left, y: evt.clientY || rect.bottom });
      contextMenuEntryRef.current = entry;
      toggleMenu(true);
    };
    const changeView = (mode: ExplorerView) => {
      if (mode === view.view) return;
      if (mode === "grid") {
        const parent = selectedEntriesRef.current.at(-1)?.parent;
        if (parent && parent !== root) {
          selectionsByDirectory.current.set(parent.path,
            selectedEntriesRef.current.filter(item => item.parent === parent).map(item => item.path));
          void navigateGrid(parent.path);
        }
      }
      view.update({ view: mode });
    };
    const viewMenu = <ExplorerViewMenu view={view.view} onChange={changeView} />;

    return (
      <div
        className={`flex min-h-0 min-w-0 flex-col gap-1 ${fitContent ? "" : "h-full max-h-full flex-1"} ${compact ? "file-processor-explorer" : ""}`}
      >
        {!directoryPage && <ControlledMenu
          {...menuProps}
          anchorPoint={anchorPoint}
          boundingBoxPadding={compact ? "8" : undefined}
          className={`file-explorer-context-menu ${compact ? "file-processor-context-menu" : ""}`}
          portal={compact}
          onClose={() => {
            contextMenuEntryRef.current = undefined;
            toggleMenu(false);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <ContextMenu
            capabilities={capabilities}
            renderExtraContextMenuItems={renderExtraContextMenuItems}
            root={root}
            selectedEntries={selectedEntries}
            onChangeWorkingDirectory={enterDirectory}
            onEntriesDeleted={clearDeletedSelection}
            onRename={grid ? renameGridEntry : undefined}
            treeActions={!grid}
            onPlay={grid ? playback.play : undefined}
            onPlayFirstFile={grid ? playback.playFirstFile : undefined}
          />
        </ControlledMenu>}
        {keyboard && (
          <EventListener
            scopeRef={keyboardScopeRef}
            onClick={(evt) => {
              if (ignoreClickEvent(evt.target as HTMLElement)) {
                return;
              }
              for (const se of selectedEntriesRef.current) {
                se.select(false);
              }
              setSelectedEntries([]);
            }}
            onDelete={() => {
              const entries = selectedEntriesRef.current.filter(canDeleteEntry);

              if (entries.length > 0 && capabilities?.includes("delete")) {
                createPortal(DeleteConfirmationModal, {
                  entries,
                  rootPath: rootRef.current?.path,
                  onDeleted: clearDeletedSelection,
                });

                return true;
              }

              return false;
            }}
            onKeyDown={(key, evt) => {
              log("event listener", "key down", key, evt);
              key = key.length === 1 ? key.toLowerCase() : key;
              if (grid && key === "F2" && selectedEntriesRef.current.length === 1) {
                evt.preventDefault();
                renameGridEntry(selectedEntriesRef.current[0]);
                return;
              }
              if (grid && (key.startsWith("Arrow") || key === "Enter")) return;
              const c = !hasKeyboardModifier(evt)
                ? (_.keys(FileSystemTreeEntryCapabilityMap).find(
                    (k) => FileSystemTreeEntryCapabilityMap[k as Capability].shortcut?.key == key,
                  ) as Capability | undefined)
                : undefined;

              if (c) {
                if (capabilities?.includes(c)) {
                  evt.stopPropagation();
                  evt.preventDefault();
                  switch (c) {
                    case "wrap":
                      if (selectedEntriesRef.current.length > 0) {
                        createPortal(WrapModal, {
                          entries: selectedEntriesRef.current,
                        });
                      }
                      break;
                    case "extract":
                      if (selectedEntriesRef.current.length > 0) {
                        createPortal(ExtractModal, {
                          entries: selectedEntriesRef.current,
                        });
                      }
                      break;
                    case "move":
                      if (selectedEntriesRef.current.length > 0) {
                        createPortal(FolderSelector, {
                          onSelect: (path: string) => {
                            return BApi.file.moveEntries({
                              destDir: path,
                              entryPaths: selectedEntriesRef.current.map((e) => e.path),
                            });
                          },
                          sources: ["media library", "custom"],
                        });
                      }
                      break;
                    case "delete":
                      break;
                    case "rename":
                      break;
                    case "decompress":
                      if (selectedEntriesRef.current.length > 0) {
                        BApi.file.decompressFiles({
                          paths: selectedEntriesRef.current.map((e) => e.path),
                        });
                      }
                      break;
                    case "delete-all-same-name":
                      break;
                    case "group":
                      break;
                    case "play":
                      break;
                    case "play-first-file":
                      if (selectedEntriesRef.current.length == 1) {
                        if (grid) void playback.playFirstFile(selectedEntriesRef.current[0]);
                        else selectedEntriesRef.current[0].ref?.playFirstFile();
                      }
                      break;
                  }
                }
              } else {
                switch (key) {
                  case "a": {
                    if (matchesPrimaryShortcut(evt, "a") && selectable !== "disabled") {
                      evt.preventDefault();
                      let parent: Entry | undefined;

                      for (const se of selectedEntriesRef.current) {
                        if (se.parent) {
                          if (!parent || parent.path.startsWith(se.parent.path)) {
                            parent = se.parent;
                          }
                        }
                      }
                      parent ??= rootRef.current;

                      log("Select all filtered children of entry", parent);

                      if (parent) {
                        const newSelectedEntries: Entry[] = [];

                        for (const c of parent.filteredChildren) {
                          newSelectedEntries.push(c);
                          c.select(true);
                        }
                        const others = selectedEntriesRef.current.filter(
                          (s) => !newSelectedEntries.includes(s),
                        );

                        for (const o of others) {
                          o.select(false);
                        }
                        setSelectedEntries(newSelectedEntries);
                      }
                    }
                    break;
                  }
                  case "ArrowUp":
                  case "ArrowDown":
                  case "ArrowLeft":
                  case "ArrowRight": {
                    if (hasKeyboardModifier(evt)) break;
                    const horizontal = key === "ArrowLeft" || key === "ArrowRight";
                    if (horizontal && !expandable) break;
                    const rowPath = (evt.target as Element).closest<HTMLElement>("[data-entry-path]")?.dataset.entryPath;
                    const current = rowPath != null ? root.nodeMap[rowPath] :
                      pendingKeyboardFocus.current ?? selectedEntriesRef.current.at(-1);
                    let next: Entry | undefined;
                    evt.preventDefault();
                    if (key === "ArrowRight") {
                      if (!current?.expandable || current.status !== EntryStatus.Default) break;
                      if (!current.expanded) {
                        current.expand();
                        break;
                      }
                      next = current.filteredChildren[0];
                    } else if (key === "ArrowLeft") {
                      if (current?.expanded) {
                        current.collapse();
                        break;
                      }
                      if (current?.parent !== root) next = current?.parent;
                    } else {
                      next = adjacentTreeEntry(root, current, key === "ArrowUp");
                    }
                    if (!next) break;
                    pendingKeyboardFocus.current = next;
                    keyboardScopeRef.current?.focus({ preventScroll: true });
                    if (selectable !== "disabled") {
                      for (const item of selectedEntriesRef.current) if (item !== next) item.select(false);
                      next.select(true);
                      selectedEntriesRef.current = [next];
                      setSelectedEntries([next]);
                      shiftSelectionStartRef.current = next;
                    }
                    next.parent?.ref?.scrollTo(next.path);
                    const row = next.dom?.querySelector<HTMLElement>(".entry-main");
                    if (row?.isConnected) {
                      pendingKeyboardFocus.current = undefined;
                      row.focus({ preventScroll: true });
                      row.scrollIntoView?.({ block: "nearest", inline: "nearest" });
                    }
                    break;
                  }
                  case "Enter": {
                    if (hasKeyboardModifier(evt)) break;
                    if (selectedEntriesRef.current.length === 1) {
                      const entry = selectedEntriesRef.current[0];

                      if (entry.isDirectoryOrDrive) {
                        void enterDirectory(entry.path);
                      }
                    }
                    break;
                  }
                  case "c": {
                    if (!capabilities?.includes("move")) break;
                    if (matchesPrimaryShortcut(evt, "c") && selectedEntriesRef.current.length > 0) {
                      evt.preventDefault();
                      const paths = selectedEntriesRef.current.map((e) => e.path);

                      clipboardStore.copy(paths);
                      toast.success(t<string>("Copied {{count}} items", { count: paths.length }));
                    }
                    break;
                  }
                  case "x": {
                    if (!capabilities?.includes("move")) break;
                    if (matchesPrimaryShortcut(evt, "x") && selectedEntriesRef.current.length > 0) {
                      evt.preventDefault();
                      const paths = selectedEntriesRef.current.map((e) => e.path);

                      clipboardStore.cut(paths);
                      toast.success(t<string>("Cut {{count}} items", { count: paths.length }));
                    }
                    break;
                  }
                  case "v": {
                    if (!capabilities?.includes("move")) break;
                    if (matchesPrimaryShortcut(evt, "v") && clipboardStore.paths.length > 0) {
                      evt.preventDefault();
                      const { paths, mode } = clipboardStore;

                      // Determine destination directory based on selection
                      let destDir: string | undefined;

                      if (selectedEntriesRef.current.length === 0) {
                        // No selection -> paste to working directory
                        destDir = rootRef.current?.path;
                      } else if (
                        selectedEntriesRef.current.length === 1 &&
                        selectedEntriesRef.current[0].isDirectoryOrDrive
                      ) {
                        // Single directory selected -> paste into it
                        destDir = selectedEntriesRef.current[0].path;
                      }
                      // If file(s) selected or multiple items selected -> don't paste

                      if (destDir) {
                        // Skip if all items are already in the destination directory (only for cut mode)
                        if (mode === "cut") {
                          const allItemsAlreadyInDest = paths.every(
                            (p) => getStandardParentPath(p) === destDir,
                          );

                          if (allItemsAlreadyInDest) {
                            break;
                          }
                        }

                        const apiCall =
                          mode === "copy"
                            ? BApi.file.copyEntries({ destDir, entryPaths: paths })
                            : BApi.file.moveEntries({ destDir, entryPaths: paths });

                        apiCall.then(() => {
                          const message =
                            mode === "copy"
                              ? t<string>("Copied {{count}} items", { count: paths.length })
                              : t<string>("Moved {{count}} items", { count: paths.length });

                          toast.success(message);
                          if (mode === "cut") {
                            clipboardStore.clear();
                          }
                        });
                      }
                    }
                    break;
                  }
                }
              }
            }}
            onSelectionModeChange={(m) => {
              selectionModeRef.current = m;
              forceUpdate();
            }}
          />
        )}
        {!onActivateFile && <div
          className={
            compact
              ? "file-explorer-toolbar flex shrink-0 items-center gap-0.5"
              : "flex min-w-0 shrink-0 flex-wrap items-center bg-default-100 dark:bg-default-50"
          }
        >
          {!directoryPage && <Button
            isIconOnly
            aria-label={t("fileExplorer.navigation.back")}
            isDisabled={historyRootPaths.length == 0}
            radius={"none"}
            size={"sm"}
            title={t("fileExplorer.navigation.back")}
            variant={"light"}
            onClick={() => {
              const newRoot = historyRootPathsRef.current.pop();

              setHistoryRootPaths([...historyRootPathsRef.current]);
              if (grid) void navigateGrid(newRoot ?? "", undefined, false);
              else void initialize(newRoot, false);
            }}
          >
            <ArrowLeftOutlined className={"text-base"} />
          </Button>}
          <Button
            isIconOnly
            aria-label={t("fileExplorer.navigation.parent")}
            isDisabled={!canGoToParent}
            radius={"none"}
            size={"sm"}
            title={t("fileExplorer.navigation.parent")}
            variant={"light"}
            onPress={() => {
              if (canGoToParent && parentPath !== undefined) enterDirectory?.(parentPath);
            }}
          >
            <ArrowUpOutlined className={"text-base"} />
          </Button>
          {((!directoryPage && storage?.isRestricted && !rootPaths?.length) || !!directoryPage) && (
            <ActionButton intent="ghost" iconOnly
              aria-label={t(directoryPage ? "workflow.processing.inputFiles.root" : "fileExplorer.storage.locations")}
              isDisabled={!!directoryPage && !directoryPage.directory}
              size="sm"
              title={t(directoryPage ? "workflow.processing.inputFiles.root" : "fileExplorer.storage.locations")}
              onPress={() => directoryPage ? enterDirectory?.("") : void initialize()}
            >
              <HomeOutlined className="text-base" />
            </ActionButton>
          )}
          {!directoryPage && canRunNativeAction && (
            <Button
              isIconOnly
              aria-label={t("fileExplorer.contextMenu.openInFileManager")}
              isDisabled={!root?.path}
              radius={"none"}
              size={"sm"}
              title={t("fileExplorer.contextMenu.openInFileManager")}
              variant={"light"}
              onPress={() => {
                BApi.tool.openFileOrDirectory({ path: root?.path });
              }}
            >
              <FolderOutlined className={"text-base"} />
            </Button>
          )}

          <div className="file-explorer-divider w-px h-5 bg-default-300 mx-1" />

          <Input
            aria-label={t("fileExplorer.navigation.path")}
            className={compact ? "file-explorer-path min-w-0 flex-1" : "min-w-32 flex-1"}
            classNames={{
              inputWrapper:
                "bg-transparent shadow-none data-[hover=true]:bg-default-200 group-data-[focus=true]:bg-default-200",
            }}
            endContent={
              !compact && (
                <Chip size={"sm"} variant={"light"}>
                  {selectedEntries.length} /{" "}
                  {filteredChildrenCount == childrenCount
                    ? childrenCount
                    : `${filteredChildrenCount} / ${childrenCount}`}
                </Chip>
              )
            }
            placeholder={t<string>(
              directoryPage ? "workflow.processing.inputFiles.hierarchy" : storage?.isRestricted
                ? "fileExplorer.storage.locations"
                : "fileExplorer.navigation.pathPlaceholder",
            )}
            radius={"none"}
            size={"sm"}
            isReadOnly={!!directoryPage}
            value={directoryPage ? directoryPage.directoryLabel || directoryPage.directory || directoryPage.rootLabel || "/" : inputValue}
            onKeyDown={(evt) => {
              evt.stopPropagation();
            }}
            onValueChange={(v) => {
              if (directoryPage) return;
              const path = standardizePath(v)!;

              setInputValue(path ?? "");
              clearTimeout(inputBlurHandlerRef.current);
              inputBlurHandlerRef.current = setTimeout(() => {
                initialize(path);
              }, 1000);
            }}
          />
          <Input
            aria-label={search?.label ?? t("fileExplorer.navigation.filter")}
            isClearable={!!search}
            className={compact ? "file-explorer-filter" : "w-1/4 min-w-20"}
            classNames={{
              inputWrapper:
                "bg-transparent shadow-none data-[hover=true]:bg-default-200 group-data-[focus=true]:bg-default-200",
            }}
            placeholder={search?.label ?? t<string>("fileExplorer.navigation.filter")}
            radius={"none"}
            size={"sm"}
            startContent={<SearchOutlined className={"text-base text-default-500"} />}
            value={filterInputValue}
            onKeyDown={compact ? (event) => event.stopPropagation() : undefined}
            onValueChange={(v) => setFilterInputValue(v)}
          />

          <div className="file-explorer-divider w-px h-5 bg-default-300 mx-1" />

          {!directoryPage && <Tooltip content={t<string>("fileExplorer.label.showHiddenFiles")}>
            <Button
              isIconOnly
              aria-label={t("fileExplorer.label.showHiddenFiles")}
              aria-pressed={showHiddenFiles}
              color={showHiddenFiles ? "primary" : "default"}
              radius={"none"}
              size={"sm"}
              variant={showHiddenFiles ? "flat" : "light"}
              onPress={() => {
                fsOptionsStore.patch({ showHiddenFiles: !showHiddenFiles });
              }}
            >
              {showHiddenFiles ? (
                <EyeOutlined className={"text-base"} />
              ) : (
                <EyeInvisibleOutlined className={"text-base"} />
              )}
            </Button>
          </Tooltip>}
          {/*
            Only where the files actually are. Deleting happens on the machine holding
            them, so on any other one this opens a recycle bin that has never seen a
            file this explorer showed — and no path mapping can change that, because
            there is nothing to map it to.
          */}
          {!directoryPage && !filesAreElsewhere && (!compact || capabilities?.includes("delete")) && (
            <Button
              className={"shrink-0"}
              radius={"none"}
              size={"sm"}
              startContent={<FolderOpenOutlined className={"text-base"} />}
              variant={"light"}
              onClick={() => {
                BApi.file.openRecycleBin();
              }}
            >
              {t<string>("Recycle bin")}
            </Button>
          )}
          <div className="file-explorer-view-tools flex shrink-0 items-center">
            {viewMenu}
            {keyboard && <Shortcuts capabilities={capabilities} expandable={expandable} />}
          </div>
          {/*
            Said once, where the paths are read. Everything in this tree is a path on
            the machine holding the files, and typing one from this computer into the
            box above finds nothing — which looks like a broken explorer rather than a
            question about which disk is being browsed.
          */}
          {locationNotice ??
            (!directoryPage && filesAreElsewhere && (
              <span className="max-w-full text-xs text-foreground-400 px-2">
                {t<string>("fileExplorer.tip.pathsAreOnTheServer")}
              </span>
            ))}
        </div>}
        {compact && (
          <div className="file-explorer-commandbar flex min-h-7 shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
            <div className="file-explorer-counts flex shrink-0 items-center gap-2 text-xs text-foreground-400">
              <span className="tabular-nums">
                {t(
                  filteredChildrenCount === childrenCount
                    ? "fileExplorer.selection.total"
                    : "fileExplorer.selection.filtered",
                  { count: childrenCount, visible: filteredChildrenCount },
                )}
              </span>
              {selectedEntries.length > 0 && (
                <span className="file-explorer-selected text-primary tabular-nums">
                  {t("fileExplorer.selection.selected", { count: selectedEntries.length })}
                </span>
              )}
              {!directoryPage && <Button
                aria-expanded={menuProps.state === "open"}
                aria-haspopup="menu"
                aria-label={t("fileExplorer.selection.actions")}
                className="h-7 min-h-7 min-w-0 gap-1 px-2 text-xs"
                isDisabled={
                  selectedEntries.length === 0 &&
                  (!root.path || !capabilities?.includes("create-directory"))
                }
                size="sm"
                startContent={<MoreOutlined aria-hidden />}
                variant="light"
                onClick={(event) => {
                  event.stopPropagation();
                  const rect = event.currentTarget.getBoundingClientRect();

                  setAnchorPoint({ x: rect.left, y: rect.bottom });
                  toggleMenu(true);
                }}
              >
                {t("fileExplorer.selection.actions")}
              </Button>}
              {selectedEntries.length > 0 && (
                <Button
                  isIconOnly
                  aria-label={t("fileExplorer.selection.clear")}
                  className="h-6 min-h-6 w-6 min-w-6"
                  size="sm"
                  title={t("fileExplorer.selection.clear")}
                  variant="light"
                  onClick={(event) => {
                    event.stopPropagation();
                    selectedEntriesRef.current.forEach((entry) => entry.select(false));
                    setSelectedEntries([]);
                  }}
                >
                  <CloseOutlined aria-hidden />
                </Button>
              )}
            </div>
            <div className="file-explorer-extra-tools ml-auto flex flex-wrap items-center gap-1.5">
              {toolbarContent}
            </div>
          </div>
        )}
        {navigationError !== undefined && (
          <p className="px-2 text-xs text-danger" role="alert">
            {navigationError || t("fileExplorer.storage.pathRejected")}
          </p>
        )}
        {storageOverview && (
          <p className="px-2 text-xs text-default-500">
            {t(storage?.roots.length ? "fileExplorer.storage.help" : "fileExplorer.storage.empty")}
          </p>
        )}
        {onActivateFile && ((!grid && !!directoryPage?.directory) || !hideViewMenu) && (
          <div className="flex min-w-0 shrink-0 items-center justify-end gap-1">
            {!grid && directoryPage?.directory && (
              <Button
                aria-label={t("fileExplorer.navigation.parent")}
                className="mr-auto h-7 max-w-full min-w-0 gap-1 px-2 text-xs"
                size="sm"
                variant="light"
                onPress={() => void navigateGrid(parentPath ?? "")}
              >
                <ArrowUpOutlined aria-hidden />
                <span className="truncate">{directoryPage.directory}</span>
              </Button>
            )}
            {!hideViewMenu && viewMenu}
          </div>
        )}
        <ExplorerWorkspace renderInspector={renderInspector} inspectorLabel={inspectorLabel}
          inspectorModalProps={inspectorModalProps}
          getEntryDropProps={getEntryDropProps}
          directory={root.path ? {path: root.path, name: directoryPage?.directoryLabel || root.name || root.path, isDirectory: true} : undefined}
          selectedEntries={renderInspector ? selectedEntries.map(thumbnailEntry) : []}
          open={inspectorOpen} onOpenChange={setInspectorOpen} onInspectDirectory={clearDeletedSelection}>
        {/* Keep the viewport independent of virtual rows, which derive their height from it. */}
        <div
          ref={keyboardScopeRef}
          aria-label={root.path || t("fileExplorer.navigation.path")}
          data-file-explorer-keyboard-scope=""
          role="region"
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- File shortcuts are scoped to this viewport when it has focus.
          tabIndex={keyboard ? 0 : undefined}
          className={`relative min-h-0 overflow-hidden outline-none ${fitContent ? "shrink-0" : "flex-1"} ${compact ? "file-explorer-list" : ""}`}
          onPointerDownCapture={event => {
            if (isExplorerBadgeTarget(event.target)) return;
            if (keyboard && event.target instanceof Element &&
              !event.target.closest("input, textarea, select, button, a, [role='button'], [contenteditable]")) {
              event.currentTarget.focus({ preventScroll: true });
            }
          }}
          style={
            fitContent && !grid
              ? {
                  height: `${Math.min(
                    maxContentHeight!,
                    Math.max(
                      MainLineHeight,
                      contentHeight?.rootId === root.id
                        ? contentHeight.height
                        : Math.max(1, root.filteredChildren.length || 6) * MainLineHeight,
                    ),
                  )}px`,
                  maxHeight: "64dvh",
                }
              : undefined
          }
        >
          <FileExplorerEntry
            key={root.id}
            fitExpandedFolders={fitExpandedFolders}
            externalChildren={grid}
            style={grid && root.children ? { display: "none" } : undefined}
            getEntryBadges={getEntryBadges} getEntryDropProps={getEntryDropProps}
            getEntryHighlight={getEntryHighlight} onInspectEntry={renderInspector ? inspectEntry : undefined}
            onRowMount={focusMountedRow}
            afterPlayedFirstFile={afterPlayedFirstFile}
            onActivateFile={onActivateFile}
            fileActionIcon={fileActionIcon}
            renderFileOverlay={renderFileOverlay}
            capabilities={capabilities}
            entry={root}
            onContentHeightChange={fitContent ? height => {
              if (root !== renderedRootRef.current) return;
              setContentHeight(current => current?.rootId === root.id && current.height === height ? current : { rootId: root.id, height });
            } : undefined}
            expandable={expandable}
            filter={filterObj}
            renderAfterName={(entry) => (
              <>
                {renderAfterName?.(entry)}
                {!directoryPage && storage?.isRestricted &&
                  storage.roots.some((root) => root.path === entry.path && root.readOnly) && (
                    <span className="shrink-0 text-xs text-default-400">
                      {t("fileExplorer.storage.readOnly")}
                    </span>
                  )}
              </>
            )}
            renderBeforeRightOperations={renderBeforeRightOperations}
            switchSelective={switchSelective}
            onChildrenLoaded={(e) => {
              if (root !== renderedRootRef.current || (e.root && e.root !== root)) return;
              // The previous root remains visible while validation of a new path awaits.
              // Its late listing must not mark that newer navigation ready or select rows.
              const accepted = acceptedRootRef.current;
              if (accepted?.model !== root || accepted.sequence !== initializeSeqRef.current)
                return;
              if (!defaultSelectedPathInitializedRef.current) {
                defaultSelectedPathInitializedRef.current = true;
                const standardDefaultSelectedPath = standardizePath(defaultSelectedPath);

                if (
                  standardDefaultSelectedPath != undefined &&
                  standardDefaultSelectedPath.length > 0
                ) {
                  const selectedRow = e.filteredChildren?.findIndex(
                    (c) => c.path == standardDefaultSelectedPath,
                  );

                  if (selectedRow > -1) {
                    const selected = e.filteredChildren[selectedRow];

                    selected.select(true);
                    // pick a better view
                    const scrollToRow = Math.min(e.filteredChildren.length - 1, selectedRow + 2);

                    e.ref?.scrollTo(e.filteredChildren[scrollToRow].path);
                    setSelectedEntries([selected]);
                  }
                }
              }
              if (initializedRootRef.current !== root) {
                const previous = grid ? selectionsByDirectory.current.get(root.path ?? "") : undefined;
                if (previous?.length) {
                  const restored = root.filteredChildren.filter(item => previous.includes(item.path));
                  restored.forEach(item => item.select(true));
                  setSelectedEntries(restored);
                }
                initializedRootRef.current = root;
                onInitialized?.(root?.path);
              }
              forceUpdate();
            }}
            onContextMenu={openContextMenu}
            onDoubleClick={(evt, en) => {
              if (!onDoubleClick || onDoubleClick(evt, en)) {
                if (expandable && en.expandable) {
                  if (en.expanded) {
                    en.collapse();
                  } else {
                    en.expand();
                  }
                }
              }
            }}
            onEnterDirectory={enterDirectory}
          />
          {view.gridMounted && (
            <div role="presentation" hidden={!grid || !root.children} className={fitContent ? "w-full" : "absolute inset-0"}
              onClick={event => event.stopPropagation()}>
              <ThumbnailBrowser
                folderThumbnails={folderThumbnails}
                fileActionIcon={fileActionIcon}
                renderFileOverlay={renderFileOverlay ? (entry) => renderFileOverlay(entry.path) : undefined}
                active={grid}
                rootPath={gridRootPath}
                rootLabel={directoryPage?.rootLabel ?? (!directoryPage && gridRootPath ? gridRootPath : undefined)}
                directoryLabel={directoryPage?.directoryLabel}
                getEntryBadges={getEntryBadges} getEntryDropProps={getEntryDropProps}
                getEntryHighlight={getEntryHighlight} onInspectEntry={renderInspector ? inspectEntry : undefined}
                directory={root.path ?? ""}
                entries={gridEntries}
                loadChildren={loadThumbnailChildren}
                listingVersion={viewContext === "virtual" ? directoryPage?.loadChildren : undefined}
                getThumbnailUrl={previewUrl}
                size={view.size}
                maxContentHeight={maxContentHeight}
                onSizeChange={size => view.update({ size })}
                onNavigate={(path, event) => { void navigateGrid(path, event); }}
                selectedPaths={selectedEntries.map(entry => entry.path)}
                singleClickActivation={!!onActivateFile || (!!directoryPage && selectable === "disabled")}
                onActivate={onActivateFile ?? (onDoubleClick ? (path, event) => {
                  const item = root.nodeMap[path];
                  if (item && event) onDoubleClick(event, item);
                } : undefined)}
                onSelect={selectable === "disabled" ? undefined : (path, event) => {
                  const item = root.nodeMap[path];
                  if (!item || item.type === IwFsType.Invalid) return;
                  if (event) selectionModeRef.current = event.shiftKey ? SelectionMode.Shift :
                    isPrimaryModifierPressed(event) ? SelectionMode.Ctrl : SelectionMode.Normal;
                  if (switchSelective(item)) item.select(!item.selected);
                }}
                onContextMenu={!directoryPage && selectable !== "disabled" ? (event, path) => {
                  const item = root.nodeMap[path];
                  if (!item || item.passive || item.type === IwFsType.Invalid) return;
                  if (!selectedEntries.includes(item)) {
                    selectedEntries.forEach(other => other.select(false));
                    item.select(true);
                    selectedEntriesRef.current = [item];
                    setSelectedEntries([item]);
                  }
                  openContextMenu(event, item);
                } : undefined}
                renderDetails={renderAfterName || renderBeforeRightOperations ? row => {
                  const item = root.nodeMap[row.path];
                  return item && <>{renderAfterName?.(item)}{renderBeforeRightOperations?.(item)}</>;
                } : undefined}
              />
            </div>
          )}
        </div>
        </ExplorerWorkspace>
      </div>
    );
  },
);

FilesystemExplorer.displayName = "FilesystemExplorer";
type VirtualDirectoryProps = ExplorerPresentation &
  Pick<FileExplorerProps, "selectable" | "onSelected" | "appearance" | "defaultView" | "getThumbnailUrl" | "folderThumbnails"> &
  { virtualDirectory: ExplorerDirectorySource; rememberView?: boolean };

type SuppliedDirectoryProps = (
  | { recordedDirectory: ExplorerDirectoryPage }
  | {
      directoryPage: ExplorerDirectorySource;
      onActivateFile: (relativePath: string) => void;
      fileActionIcon?: React.ReactNode;
      renderFileOverlay?: (relativePath: string) => React.ReactNode;
      view?: ExplorerView;
      onViewChange?: (view: ExplorerView) => void;
      hideViewMenu?: boolean;
      viewContext?: ExplorerViewContext;
    }
) & Pick<FileExplorerProps, "getThumbnailUrl" | "maxContentHeight" | "defaultView">;

const FileExplorer = forwardRef<FileExplorerRef, FileExplorerProps | SuppliedDirectoryProps | VirtualDirectoryProps>((props, ref) => {
  if ("virtualDirectory" in props) {
    const { virtualDirectory, ...presentation } = props;
    return <FilesystemExplorer key="virtual" viewContext="virtual" {...presentation} ref={ref} directoryPage={virtualDirectory}
      watchChanges={false} capabilities={["select", "multi-select", "range-select", "enter-directory"]} />;
  }
  if ("selectable" in props) return <FilesystemExplorer {...props} ref={ref} />;
  const picker = "directoryPage" in props;
  return (
    <FilesystemExplorer
      key={picker ? (props.viewContext ?? "picker") : "recorded"}
      viewContext={picker ? (props.viewContext ?? "picker") : "recorded"}
      ref={ref}
      directoryPage={picker ? props.directoryPage : props.recordedDirectory}
      fileActionIcon={picker ? props.fileActionIcon : undefined}
      renderFileOverlay={picker ? props.renderFileOverlay : undefined}
      onActivateFile={picker ? props.onActivateFile : undefined}
      view={picker ? props.view : undefined}
      onViewChange={picker ? props.onViewChange : undefined}
      hideViewMenu={picker ? props.hideViewMenu : undefined}
      maxContentHeight={props.maxContentHeight}
      defaultView={props.defaultView}
      getThumbnailUrl={props.getThumbnailUrl}
      selectable="disabled"
      keyboard={false}
      watchChanges={false}
      expandable
      capabilities={picker ? undefined : ["enter-directory"]}
    />
  );
});
FileExplorer.displayName = "FileExplorer";

export default FileExplorer;
