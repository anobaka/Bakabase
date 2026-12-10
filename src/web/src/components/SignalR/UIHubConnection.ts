"use client";
import type { AppNotificationMessageViewModel } from "@/core/models/AppNotification";

import { useEffect, useRef } from "react";
import { HubConnectionBuilder, HubConnectionState, LogLevel } from "@microsoft/signalr";
import delay from "delay";
import { v4 as uuidv4 } from "uuid";

import i18next from "i18next";
import { toast } from "../bakaui";

import { buildLogger } from "@/components/utils";
import envConfig from "@/config/env";

// 导入所有需要的 zustand store
import { useDownloadTasksStore } from "@/stores/downloadTasks";
import { useDependentComponentContextsStore } from "@/stores/dependentComponentContexts";
import { useFileMovingProgressesStore } from "@/stores/fileMovingProgresses";
import { useAppContextStore } from "@/stores/appContext";
import { useBulkModificationInternalsStore } from "@/stores/bulkModificationInternals";
import { useBTasksStore } from "@/stores/bTasks";
import { usePostParserTasksStore } from "@/stores/postParserTasks";
import { useIwFsEntryChangeEventsStore } from "@/stores/iwFsEntryChangeEvents";
import { useAppUpdaterStateStore } from "@/stores/appUpdaterState";
import { useThirdPartyRequestStatisticsStore } from "@/stores/thirdPartyRequestStatistics";
import { optionsStores } from "@/stores/options";
import { usePathMarksStore } from "@/stores/pathMarks";
import { useCollectionsStore } from "@/stores/collections";
import { useNotificationsStore, type NotificationViewModel } from "@/stores/notifications";
import { resourceChangedChannel, type ResourceChangeInput } from "@/services/ResourceChangedChannel";
import { applyDataSyncHubData } from "@/features/data-sync/stores/dataSync";

import { refreshAccessSession } from "@/features/access/session";

const hubEndpoint = `${envConfig.apiEndpoint}/hub/ui`;

/**
 * How long download-task pushes are allowed to pile up before being applied together.
 *
 * A running download reports progress and its current step for every file it touches, and each of
 * those used to become its own store write and therefore its own render of the whole task list.
 * With hundreds of tasks on screen that saturates the main thread: the list keeps painting, but
 * clicks queue behind it and menus take many seconds to appear. A sixth of a second is below the
 * threshold where progress looks anything but live, and turns a burst of pushes into one render.
 */
const DOWNLOAD_TASK_FLUSH_INTERVAL = 160;

const pendingDownloadTasks = new Map<number, any>();
let downloadTaskFlushTimer: ReturnType<typeof setTimeout> | null = null;

const flushDownloadTaskUpdates = () => {
  downloadTaskFlushTimer = null;

  if (pendingDownloadTasks.size === 0) {
    return;
  }

  const batch = Array.from(pendingDownloadTasks.values());

  pendingDownloadTasks.clear();
  useDownloadTasksStore.getState().updateTasks(batch);
};

/**
 * Queues one pushed task. Keyed by id, so several updates to the same task within a window collapse
 * to the newest one — which is all the UI could have shown anyway.
 */
const queueDownloadTaskUpdate = (task: any) => {
  if (task?.id == undefined) {
    return;
  }

  pendingDownloadTasks.set(task.id, task);

  if (downloadTaskFlushTimer == null) {
    downloadTaskFlushTimer = setTimeout(flushDownloadTaskUpdates, DOWNLOAD_TASK_FLUSH_INTERVAL);
  }
};

export const UIHubConnection = () => {
  // 只初始化一次
  const connRef = useRef<any>(null);
  const logRef = useRef(buildLogger(`UIHubConnection:${uuidv4()}`));
  const log = logRef.current;
  const isRunningRef = useRef(true);

  useEffect(() => {
    useDownloadTasksStore.getState().resetInitialization();
    useBTasksStore.getState().resetTasks();
    const conn = new HubConnectionBuilder()
      .withUrl(hubEndpoint)
      .configureLogging(LogLevel.Information)
      .build();

    // 事件绑定
    conn.on("GetData", (key, data) => {
      log("GetData", key, data);
      switch (key) {
        case "DownloadTask":
          // A full set supersedes anything queued: applying stale per-task pushes after it would
          // briefly resurrect rows the server has already replaced.
          pendingDownloadTasks.clear();
          useDownloadTasksStore.getState().setTasks(data);
          break;
        case "DependentComponentContext":
          useDependentComponentContextsStore.getState().setContexts(data);
          break;
        case "FileMovingProgress":
          useFileMovingProgressesStore.getState().setProgresses(data);
          break;
        case "AppContext":
          useAppContextStore.getState().update(data);
          break;
        case "BulkModificationInternals":
          useBulkModificationInternalsStore.getState().update(data);
          break;
        case "BTask":
          useBTasksStore.getState().setTasks(data);
          // A new connection no longer receives a full parser snapshot. Refresh the
          // visible server page after its authoritative execution snapshot arrives.
          usePostParserTasksStore.getState().notifyChanged();
          break;
        case "PostParserTask":
          // The active parser page requests its own server page. Do not retain a legacy full snapshot.
          usePostParserTasksStore.getState().notifyChanged();
          break;
        case "ThirdPartyRequestStatistics":
          useThirdPartyRequestStatisticsStore.getState().setStatistics(data);
          break;
      }
    });

    conn.on("GetIncrementalData", (key, data) => {
      log("GetIncrementalData", key, data);
      // Data sync's status and applies (DataSyncStatus, DataSyncApplied) go to its own store.
      if (applyDataSyncHubData(key, data)) return;
      switch (key) {
        case "DownloadTask":
          queueDownloadTaskUpdate(data);
          break;
        case "DependentComponentContext":
          useDependentComponentContextsStore.getState().updateContext(data);
          break;
        case "FileMovingProgress":
          useFileMovingProgressesStore.getState().updateProgress(data);
          break;
        case "BTask":
          useBTasksStore.getState().updateTask(data);
          break;
        case "PostParserTask":
          usePostParserTasksStore.getState().notifyChanged();
          break;
        case "PathMark":
          usePathMarksStore.getState().updateMark(data);
          break;
        case "Collection":
          // Its numbers move whenever a member is added, ignored, or acquired — the page
          // showing them should not have to poll to find out.
          useCollectionsStore.getState().updateCollection(data);
          break;
        case "Resource":
          // Backend announced resource changes (interaction patches, metadata updates, or rebuilt caches).
          resourceChangedChannel.publish(data as ResourceChangeInput);
          break;
      }
    });

    conn.on("DeleteData", (key, id) => {
      if (key === "PathMark") {
        usePathMarksStore.getState().removeMark(id as number);
      }
      if (key === "PostParserTask") {
        usePostParserTasksStore.getState().deleteTask(id);
      }
      if (key === "Collection") {
        useCollectionsStore.getState().removeCollection(id as number);
      }
    });
    conn.on("DeleteAllData", (key) => {
      if (key === "PostParserTask") {
        usePostParserTasksStore.getState().deleteAll();
      }
    });

    conn.on("GetResponse", (rsp) => {
      if (rsp.code == 0) {
        toast.success(i18next.t("status.success", "Success"));
      } else {
        toast.danger(`[${rsp.code}]${rsp.message}`);
      }
    });

    conn.on("IwFsEntriesChange", (events) => {
      useIwFsEntryChangeEventsStore.getState().addRange(events);
    });

    conn.on("OptionsChanged", (name, options) => {
      // Humanizer's Camelize() lowercases only the first char, producing
      // incorrect camelCase for names with consecutive uppercase letters
      // (e.g. "DLsiteOptions" → "dLsiteOptions" instead of "dlsiteOptions").
      const nameLower = name.toLowerCase();
      const nameFixMap: Record<string, string> = {
        uioptions: "uiOptions",
        uistyleoptions: "uiStyleOptions",
        dlsiteoptions: "dlsiteOptions",
      };

      if (nameFixMap[nameLower]) name = nameFixMap[nameLower];
      log("options changed", name, options);
      const store = optionsStores[name as keyof typeof optionsStores];

      if (store) {
        store.getState().update(options);
      }
    });

    conn.on("GetAppUpdaterState", (state) => {
      useAppUpdaterStateStore.getState().update(state);
    });

    conn.on("UpdateThirdPartyRequestStatistics", (statistics) => {
      useThirdPartyRequestStatisticsStore.getState().updateStatistics(statistics);
    });

    conn.on("RelocationPending", (payload: any) => {
      log("RelocationPending", payload);
      // Lazy-import the store to avoid pulling React modules into the hub init path
      // when the user hasn't visited any page that uses this state yet.
      import("@/stores/relocationPending").then(({ useRelocationPendingStore }) => {
        useRelocationPendingStore.getState().set(payload);
      });
    });

    conn.on("LegacyInstallAppDataDetected", (payload: any) => {
      log("LegacyInstallAppDataDetected", payload);
      import("@/stores/legacyInstallNotice").then(({ useLegacyInstallNoticeStore }) => {
        useLegacyInstallNoticeStore.getState().set(payload);
      });
    });

    conn.on("OnPersistentNotification", (notification: NotificationViewModel) => {
      log("OnPersistentNotification", notification);

      useNotificationsStore.getState().appendIncoming(notification);

      // Title and body go into their own slots — stuffing them into title with "\n"
      // doesn't render as a line break and forces all the text through the title
      // column, which looked squeezed. Widen the toast container too so longer
      // titles / bodies don't wrap awkwardly in HeroUI's default ~320px width.
      const props = {
        title: notification.title,
        description: notification.body ?? undefined,
        timeout: 5000,
        placement: "bottom-right",
        classNames: { base: "max-w-md min-w-0 w-auto" },
      };

      switch (notification.severity) {
        case 0:
          toast.default(props);
          break;
        case 1:
          toast.success(props);
          break;
        case 2:
          toast.warning(props);
          break;
        case 3:
          toast.danger(props);
          break;
        default:
          toast.default(props);
      }
    });

    conn.on("OnNotification", (notification: AppNotificationMessageViewModel) => {
      log("OnNotification", notification);

      const message = notification.message
        ? `${notification.title}\n${notification.message}`
        : notification.title;

      const duration =
        notification.behavior === 0 // AutoDismiss
          ? notification.durationMs || 5000
          : 0; // 0 means persistent

      const props = { title: message, timeout: duration, placement: "bottom-right" };

      // Map severity to toast method
      switch (notification.severity) {
        case 0: // Info
          toast.default(props);
          break;
        case 1: // Success
          toast.success(props);
          break;
        case 2: // Warning
          toast.warning(props);
          break;
        case 3: // Error
          toast.danger(props);
          break;
        default:
          toast.default(props);
      }
    });

    async function onConnected() {
      log("connected");
      await conn.send("GetInitialData");
    }

    // 监听连接关闭事件
    conn.onclose(async () => {
      if (isRunningRef.current) void refreshAccessSession();
      useDownloadTasksStore.getState().resetInitialization();
      pendingDownloadTasks.clear();
      // The task list mirrors a live feed, so a dead feed means we no longer know what
      // is running — and the last thing we heard is almost always "Running". Keeping it
      // left the assistant animating its working overlay forever behind a client that
      // had lost its server; the reconnect below asks for the full set again anyway.
      useBTasksStore.getState().resetTasks();
      log("connection closed, attempting to reconnect...");
    });

    // 后台守护循环 - 每5秒检查一次连接状态
    const guardLoop = async () => {
      while (isRunningRef.current) {
        try {
          if (conn.state === HubConnectionState.Disconnected) {
            log("connection disconnected, attempting to connect...");
            try {
              await conn.start();
              await onConnected();
            } catch (err) {
              if (err && typeof err === "object" && "statusCode" in err && err.statusCode === 401)
                void refreshAccessSession();
              useDownloadTasksStore.getState().resetInitialization();
              log("start failed:", err);
            }
          }
        } catch (err) {
          log("guard loop error:", err);
        } finally {
          await delay(5000);
        }
      }
    };

    guardLoop();

    connRef.current = conn;

    return () => {
      useDownloadTasksStore.getState().resetInitialization();
      useBTasksStore.getState().resetTasks();
      isRunningRef.current = false;
      if (downloadTaskFlushTimer != null) {
        clearTimeout(downloadTaskFlushTimer);
        downloadTaskFlushTimer = null;
      }
      pendingDownloadTasks.clear();
      conn.stop();
    };
  }, []);

  return null;
};
