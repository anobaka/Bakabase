import type { IEntryFilter } from "@/core/models/FileExplorer/Entry";
import type { ExplorerDirectorySource } from "./DirectoryPage";
import type { BTask } from "@/core/models/BTask";

import diff from "deep-diff";
import _ from "lodash";

import { Entry } from "@/core/models/FileExplorer/Entry";
import BApi from "@/sdk/BApi";
import { buildLogger, getStandardParentPath } from "@/components/utils";
import { BTaskResourceType, BTaskStatus, IwFsEntryChangeType, IwFsType } from "@/sdk/constants";
import { useBTasksStore } from "@/stores/bTasks";
import { useIwFsEntryChangeEventsStore } from "@/stores/iwFsEntryChangeEvents";
import DirectoryObserver from "./DirectoryObserver";

const log = buildLogger("RootEntry");

enum RenderType {
  ForceUpdate = 1,
  Children = 2,
}

type RenderingQueueItem = { path: string; type: RenderType };

class RenderingQueue {
  private _queue: RenderingQueueItem[] = [];

  push(path: string, type: RenderType) {
    this._queue.push({
      path,
      type,
    });
  }

  deQueueAll(): RenderingQueueItem[] {
    const q = this._queue;

    this._queue = [];

    return q;
  }

  shrink() {
    const map: { [key: string]: RenderType } = {};

    for (const i in this._queue) {
      const item = this._queue[i]!;

      if (item.path in map) {
        map[item.path] |= item.type;
      } else {
        map[item.path] = item.type;
      }
    }
    this._queue = Object.keys(map).map<RenderingQueueItem>((x) => ({
      path: x,
      type: map[x]!,
    }));
  }

  get length(): number {
    return this._queue.length;
  }
}

class RootEntry extends Entry {
  public nodeMap: Record<string, Entry> = Object.create(null);
  public filter: IEntryFilter = {};
  private _fsWatcher: ReturnType<typeof setInterval> | undefined;
  private _keepAliveInterval: ReturnType<typeof setInterval> | undefined;
  private _processingFsEvents: boolean = false;
  private _resizeObserver: ResizeObserver | undefined;
  private _directoryObserver?: DirectoryObserver;
  private _observationReady = false;
  private static readonly KEEP_ALIVE_INTERVAL_MS = 30000; // Send keep-alive every 30 seconds

  patchFilter(filter?: Partial<IEntryFilter>) {
    this.filter = {
      ...(this.filter || {}),
      ...(filter || {}),
    };
  }

  private _initialized: boolean = false;
  private _disposed = false;

  async _compareBTasks(renderingQueue: RenderingQueue) {
    const self = this;
    const bTasks = useBTasksStore.getState().tasks;
    const targetTasks = bTasks.filter(x => x.resourceType == BTaskResourceType.FileSystemEntry);
    const targetTasksMap: Record<string, BTask[]> = _.flatMap(targetTasks, (t) =>
      (t.resourceKeys ?? []).map((k) => ({
        path: k as string,
        task: t,
      })),
    ).reduce<Record<string, BTask[]>>((s, t) => {
      if (t.path in s) {
        s[t.path].push(t.task);
      } else {
        s[t.path] = [t.task];
      }

      return s;
    }, {});

    // log(targetTasksMap);

    for (const path of Object.keys(self.nodeMap)) {
      const node = self.nodeMap[path]!;
      const prevTask = node.task;
      const incomingTasks = (targetTasksMap[path] ?? []).sort(
        (a, b) => -a.createdAt?.localeCompare(b.createdAt),
      );
      let task: BTask | undefined = incomingTasks[0];

      // log(task);

      if (task) {
        if (task.status == BTaskStatus.Completed || task.status == BTaskStatus.Cancelled) {
          task = undefined;
        }
      }

      // if (incomingTasks.length > 1) {
      //   task = _.sortBy(incomingTasks, (x) => {
      //     switch (x.status) {
      //       case BTaskStatus.Error:
      //         return -1;
      //       case BTaskStatus.Running:
      //         return 0;
      //       case BTaskStatus.Paused:
      //         return 1;
      //       case BTaskStatus.NotStarted:
      //         return 2;
      //       case BTaskStatus.Completed:
      //       case BTaskStatus.Cancelled:
      //         return 999;
      //     }
      //   })[0];
      // }
      const differences = diff(prevTask, task);

      if (differences) {
        log("TaskChanged", differences, "current: ", task, "previous: ", prevTask);
        renderingQueue.push(path, RenderType.ForceUpdate);
        node.task = task;
      }
    }
  }

  async _consumeFsEvents(renderingQueue: RenderingQueue) {
    const self = this;
    const data = useIwFsEntryChangeEventsStore.getState();
    const dispatchers = {
      addRange: useIwFsEntryChangeEventsStore.getState().addRange,
      clear: useIwFsEntryChangeEventsStore.getState().clear,
      // ... 其它 action如有
    };
    const { events } = data;

    if (events.length > 0) {
      log("handling events", events, self);
      dispatchers.clear();

      // Performance optimization
      // 1. Continuous created and deleted events in same directory can be merged safely;
      // 2. We keep the last task info for each entry;
      // 3. [Warning]Merge others events may cause unstable behavior

      // ignore previous tasks
      // path - event index
      // const taskCache: { [key: string]: number } = {};
      // const redundantTaskEventIndexes: number[] = [];

      // for (let i = 0; i < events.length; i++) {
      //   const e = events[i]!;
      //
      //   if (e.type == IwFsEntryChangeType.TaskChanged) {
      //     if (e.path in taskCache) {
      //       redundantTaskEventIndexes.push(taskCache[e.path]!);
      //     }
      //     taskCache[e.path] = i;
      //   }
      // }
      // const filteredEvents = events.filter((_, i) => !redundantTaskEventIndexes.includes(i));
      //
      // if (filteredEvents.length != events.length) {
      //   log(
      //     `Reduced ${events.length - filteredEvents.length} task events for same path`,
      //     filteredEvents,
      //   );
      // }

      for (let i = 0; i < events.length; i++) {
        const evt = events[i]!;
        const changedEntryPath = evt.type == IwFsEntryChangeType.Renamed ? evt.prevPath! : evt.path;
        const changedEntry: Entry | undefined = self.nodeMap[changedEntryPath];
        const parentPath = getStandardParentPath(evt.path);
        const parent: Entry | undefined = parentPath ? self.nodeMap[parentPath] : undefined;

        log(
          "Try to locate parent",
          "path:",
          parentPath,
          "parent:",
          parent,
          "nodeMap:",
          self.nodeMap,
        );
        log(
          `File system entry changed: [${IwFsEntryChangeType[evt.type]}]${evt.path}`,
          "Event: ",
          evt,
          "Entry: ",
          changedEntry,
        );

        if (!changedEntry) {
          if (parent) {
            switch (evt.type) {
              case IwFsEntryChangeType.Created:
                await parent.addChildByPath(evt.path, false);
                log("Add to children", evt.path, parent.children);
                renderingQueue.push(parent.path, RenderType.Children);
                break;
              case IwFsEntryChangeType.Renamed:
                // Not rendered, ignore
                break;
              case IwFsEntryChangeType.Changed:
                // Not rendered, ignore
                break;
              case IwFsEntryChangeType.Deleted:
                if (parent.childrenCount != undefined) {
                  parent.childrenCount! -= 1;
                }
                renderingQueue.push(parent.path, RenderType.ForceUpdate);
                break;
              // case IwFsEntryChangeType.TaskChanged:
              //   // Not rendered, ignore
              //   break;
            }
          }
        } else {
          switch (evt.type) {
            case IwFsEntryChangeType.Created:
              // Never happens
              break;
            case IwFsEntryChangeType.Renamed:
              if (parent) {
                await parent.replaceChildByPath(evt.prevPath!, evt.path, false);
                renderingQueue.push(parent.path, RenderType.Children);
              }
              break;
            case IwFsEntryChangeType.Changed:
              // Ignore
              break;
            case IwFsEntryChangeType.Deleted:
              if (parent) {
                changedEntry.delete(false);
                renderingQueue.push(parent.path, RenderType.Children);
              }
              break;
          }
        }
      }
    }
  }

  /** Changing task permissions must not discard the current selection or expanded tree.
   * Singleton watcher changes still use the normal root lifecycle. */
  updateIndependentObservation(watchChanges: boolean | "poll"): boolean {
    if (this.watchChanges === true || watchChanges === true) return false;
    if (this.watchChanges === watchChanges) return true;
    this._directoryObserver?.stop();
    this._directoryObserver = undefined;
    this.watchChanges = watchChanges;
    this._startDirectoryObservation();
    return true;
  }

  private _startDirectoryObservation() {
    if (!this._observationReady || this._disposed || !this.path || this.watchChanges !== "poll" || this._directoryObserver) return;
    this._directoryObserver = new DirectoryObserver(this, () => {
      const queue = new RenderingQueue();
      void this._compareBTasks(queue).then(() => {
        if (!this._disposed) for (const { path } of queue.deQueueAll()) this.nodeMap[path]?.forceUpdate();
      });
    });
    this._directoryObserver.start();
  }

  async initialize() {
    if (!this._initialized) {
      this._disposed = false;
      this._initialized = true;
      log("Initializing...", this);
      await this._stop();
      if (this._disposed) return;
      this._observationReady = true;
      this._startDirectoryObservation();
      if (this.path && this.watchChanges === true) {
        log("Start watching", this.path, this);
        await BApi.file.startWatchingChangesInFileProcessorWorkspace(
          { path: this.path },
          { showErrorToast: () => false },
        );
        if (this._disposed) return;

        // Start keep-alive interval
        this._keepAliveInterval = setInterval(() => {
          BApi.file.keepAliveFileProcessorWatcher({ showErrorToast: () => false });
        }, RootEntry.KEEP_ALIVE_INTERVAL_MS);

        const renderingQueue = new RenderingQueue();
        const self = this;

        this._fsWatcher = setInterval(async () => {
          if (self._processingFsEvents) {
            return;
          }
          self._processingFsEvents = true;

          await self._consumeFsEvents(renderingQueue);
          await self._compareBTasks(renderingQueue);
          const originalRenderingTimes = renderingQueue.length;

          renderingQueue.shrink();
          let actualRenderingTimes = 0;

          const rq = renderingQueue.deQueueAll();

          // log('RenderingQueue', rq);
          for (let i = 0; i < rq.length; i++) {
            const { path, type } = rq[i]!;
            const entry = self.nodeMap[path];

            if (entry) {
              if (type & RenderType.Children) {
                entry.renderChildren();
                actualRenderingTimes++;
              }
              if (type & RenderType.ForceUpdate) {
                entry.forceUpdate();
                actualRenderingTimes++;
              }
            }
          }

          if (actualRenderingTimes != originalRenderingTimes) {
            log(
              `Reduced ${originalRenderingTimes - actualRenderingTimes} rendering times totally`,
              rq,
            );
          }

          self._processingFsEvents = false;
        }, 500);
      }

      // Everything above awaits HTTP round-trips, and initialize() itself is called as a
      // floating promise from a React effect — so the component can unmount while we wait and
      // `dom` goes null. `_ref?.dom!` asserted that possibility away (IEntryRef.dom is declared
      // nullable) and threw "Cannot read properties of null (reading 'parentElement')". Guard
      // it the way recalculateChildrenWidth already does.
      const dom = this._ref?.dom;

      if (dom) {
        this.childrenWidth = dom.parentElement?.clientWidth ?? 0;

        this._resizeObserver = new ResizeObserver((c) => {
          const parent = c[0];

          log("Size of parent changed", parent);
          this.recalculateChildrenWidth();
        });
        this._resizeObserver.observe(dom);
      } else {
        log("No dom to observe — entry was detached while initializing");
      }
    }
  }

  async _stop() {
    // if (this._fsWatcher) {
    // console.trace();
    log("Stopping watcher", this, this.path, this._fsWatcher);
    clearInterval(this._fsWatcher);
    clearInterval(this._keepAliveInterval);
    this._directoryObserver?.stop();
    this._directoryObserver = undefined;
    // A pathless (virtual multi-root) entry never started the server-side watcher — and the
    // watcher is a global singleton, so calling stop here would kill a watch some other
    // explorer instance legitimately owns.
    if (!this.path || this.watchChanges !== true) {
      return;
    }
    // Best-effort. This releases server-side watcher state, so when the backend is already
    // gone — app shutting down, service restarting, page unloading — the fetch rejects with
    // "Failed to fetch" and there is nothing left to release anyway. Swallowing it matters
    // because every caller is a floating promise, where a rejection reads as a crash.
    try {
      await BApi.file.stopWatchingChangesInFileProcessorWorkspace();
    } catch (e) {
      log("Failed to stop watching, ignoring", e);
    }
    useIwFsEntryChangeEventsStore.getState().clear();
    // }
  }

  async dispose(): Promise<void> {
    this._disposed = true;
    this._observationReady = false;
    this._resizeObserver?.disconnect();
    await this._stop();
  }

  public showHiddenFiles: boolean = false;

  constructor(
    path?: string,
    showHiddenFiles: boolean = false,
    private watchChanges: boolean | "poll" = true,
    readonly directoryPage?: ExplorerDirectorySource,
  ) {
    super({ path });
    this.root = this;
    this.expanded = true;
    this.type = IwFsType.Directory;
    this.showHiddenFiles = showHiddenFiles;
    this.nodeMap[this.path] = this;
  }
}

export default RootEntry;
