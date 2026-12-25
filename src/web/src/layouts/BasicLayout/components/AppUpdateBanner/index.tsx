"use client";

import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CloseOutlined,
  FileTextOutlined,
  PoweroffOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { TbSparkles } from "react-icons/tb";

import { describeUpdateError } from "@/utils/describeUpdateError";
import { Progress, Spinner, Tooltip } from "@/components/bakaui";
import { Button } from "@/components/bakaui-next/base";
import { useChangelogModal } from "@/components/Changelog";
import { useAppVersionCheck } from "@/stores/appVersionChecks";
import { UpdaterStatus } from "@/sdk/constants";
import { startAppUpdate, useAppUpdaterStateStore } from "@/stores/appUpdaterState";
import { useIsPureClient, useIsRemoteClient, useRemoteAccessStore } from "@/stores/remoteAccess";
import { useRemoteServerUpdateRestart, useUpdateRestart } from "@/components/UpdateRestart";

import "./updates.css";

export type AppUpdateBannerViewState =
  | { kind: "checking" }
  | { kind: "available"; version: string }
  | { kind: "downloading"; version?: string; percentage?: number }
  | { kind: "pendingRestart"; version?: string }
  | { kind: "failed"; error?: string }
  | { kind: "hidden" };

interface ViewProps {
  collapsed: boolean;
  state: AppUpdateBannerViewState;
  restarting?: boolean;
  remoteRestarting?: boolean;
  restartUnconfirmed?: boolean;
  onRestart: () => void;
  onRetry: () => void;
  onDismiss: () => void;
  /** Absent while no version is known yet — then no changelog button is offered. */
  onShowChangelog?: () => void;
}

// Keep progress and action rows aligned in both sidebar widths.
const buttonLikeBase =
  "bk-update-status min-h-8 px-3 py-1 rounded-lg border border-default-200 dark:border-default-100 bg-transparent text-xs text-foreground-500 flex items-center box-border";

export const AppUpdateBannerView: React.FC<ViewProps> = ({
  collapsed,
  state,
  restarting = false,
  remoteRestarting = false,
  restartUnconfirmed = false,
  onRestart,
  onRetry,
  onDismiss,
  onShowChangelog,
}) => {
  const { t } = useTranslation();

  if (state.kind === "hidden") return null;

  const wrapperClass = `bk-nav-updates flex flex-col gap-1.5 ${collapsed ? "px-2 py-1.5 items-center" : "px-3 py-1.5"}`;
  const labelClass = "bk-update-label text-xs truncate whitespace-nowrap";

  // One shape for every state: the primary action fills the row beside a single
  // trailing icon button. Collapsed, the pair stacks instead.
  const actionRow = (primary: React.ReactNode, trailing: React.ReactNode) => (
    <div className={`flex gap-1 ${collapsed ? "flex-col items-center" : "items-center"}`}>
      <div className={collapsed ? "" : "flex-1 min-w-0"}>{primary}</div>
      {trailing}
    </div>
  );

  // Nobody should be asked to install a version they cannot read about first, so
  // the primary action gives up the far edge of the rail to the release notes.
  const withChangelog = (primary: React.ReactNode) => {
    if (!onShowChangelog) return primary;

    const changelogLabel = t<string>("changelog.view");

    return actionRow(
      primary,
      <Tooltip content={changelogLabel} placement="right">
        <Button
          iconOnly
          aria-label={changelogLabel}
          intent="ghost"
          size="sm"
          onPress={onShowChangelog}
        >
          <FileTextOutlined />
        </Button>
      </Tooltip>,
    );
  };

  if (state.kind === "checking") {
    return (
      <div className={wrapperClass}>
        <Tooltip
          content={t<string>("appUpdate.checking")}
          isDisabled={!collapsed}
          placement="right"
        >
          <div className={`${buttonLikeBase} gap-2 ${collapsed ? "px-2" : ""}`}>
            <Spinner size="sm" />
            {!collapsed && <span className={labelClass}>{t<string>("appUpdate.checking")}</span>}
          </div>
        </Tooltip>
      </div>
    );
  }

  if (state.kind === "available") {
    const availableLabel = t<string>("appUpdate.available", { version: state.version });

    return (
      <div className={wrapperClass}>
        {actionRow(
          <Tooltip content={availableLabel} isDisabled={!collapsed} placement="right">
            <Button
              aria-label={availableLabel}
              className="bk-update-action"
              iconOnly={collapsed}
              intent="primary"
              size="sm"
              onPress={onShowChangelog}
            >
              <TbSparkles />
              {!collapsed && <span className={labelClass}>{availableLabel}</span>}
            </Button>
          </Tooltip>,
          <Tooltip content={t<string>("appUpdate.dismiss")} placement="right">
            <Button
              iconOnly
              aria-label={t<string>("appUpdate.dismiss")}
              intent="ghost"
              size="sm"
              onPress={onDismiss}
            >
              <CloseOutlined />
            </Button>
          </Tooltip>,
        )}
      </div>
    );
  }

  if (state.kind === "pendingRestart") {
    const restartLabel = t<string>(
      remoteRestarting ? "appUpdate.serverRestarting" : "appUpdate.restartToUpdate",
    );
    const restartButton = (
      <Tooltip content={restartLabel} isDisabled={!collapsed} placement="right">
        <Button
          aria-label={restartLabel}
          className="bk-update-action"
          iconOnly={collapsed}
          intent="primary"
          isDisabled={restarting}
          size="sm"
          onPress={onRestart}
        >
          {remoteRestarting ? <Spinner size="sm" /> : <PoweroffOutlined />}
          {!collapsed && <span className={labelClass}>{restartLabel}</span>}
        </Button>
      </Tooltip>
    );
    const whatsNewText = state.version
      ? t<string>("appUpdate.whatsNewVersion", { version: state.version })
      : t<string>("appUpdate.whatsNew");

    return (
      <div className={wrapperClass}>
        {collapsed ? (
          withChangelog(restartButton)
        ) : (
          <>
            {restartButton}
            {onShowChangelog && (
              <Button
                aria-label={t<string>("changelog.view")}
                className="bk-update-whatsnew"
                intent="ghost"
                size="sm"
                onPress={onShowChangelog}
              >
                <FileTextOutlined />
                <span className={labelClass}>{whatsNewText}</span>
              </Button>
            )}
          </>
        )}
        {restartUnconfirmed && !collapsed && (
          <span className="bk-update-delayed text-xs text-warning-500">
            {t<string>("appUpdate.serverRestartUnconfirmed")}
          </span>
        )}
      </div>
    );
  }

  if (state.kind === "failed") {
    const described = describeUpdateError(state.error);
    const explanation = described ? t<string>(described.messageKey) : undefined;
    const tooltipContent = [t<string>("appUpdate.failed"), explanation].filter(Boolean).join(" — ");

    return (
      <div className={wrapperClass}>
        {/* The trailing slot is the dismiss button here rather than the changelog
            one: retry and dismiss already fill the row, and a third button would
            squeeze the label out. The row used to be `justify-between`, which
            left retry at its content width while the other states spanned the rail. */}
        {actionRow(
          <Tooltip className="max-w-[320px]" content={tooltipContent} placement="right">
            <Button
              aria-label={t<string>("appUpdate.clickToRetry")}
              className="bk-update-action"
              iconOnly={collapsed}
              intent="danger"
              size="sm"
              onPress={onRetry}
            >
              <WarningOutlined />
              {!collapsed && (
                <span className={labelClass}>{t<string>("appUpdate.clickToRetry")}</span>
              )}
            </Button>
          </Tooltip>,
          <Tooltip content={t<string>("appUpdate.dismiss")} placement="right">
            <Button
              iconOnly
              aria-label={t<string>("appUpdate.dismiss")}
              intent="ghost"
              size="sm"
              onPress={onDismiss}
            >
              <CloseOutlined />
            </Button>
          </Tooltip>,
        )}
        {/* Expanded sidebar previously showed nothing at all — the cause was only
            reachable by hovering while collapsed. */}
        {!collapsed && explanation && (
          <div className="bk-update-explanation text-[11px] leading-snug text-foreground-500 break-words">
            {explanation}
          </div>
        )}
      </div>
    );
  }

  const versionLabel = state.version ?? "";

  return (
    <div className={wrapperClass}>
      {withChangelog(
        <Tooltip
          content={`${t<string>("appUpdate.downloading")} ${versionLabel}`.trim()}
          isDisabled={!collapsed}
          placement="right"
        >
          <div
            className={`${buttonLikeBase} flex-col justify-center gap-1 w-full ${collapsed ? "px-2" : "px-2.5"}`}
          >
            {!collapsed && (
              <div className={labelClass}>
                {t<string>("appUpdate.downloading")} {versionLabel}
              </div>
            )}
            <Progress
              aria-label="downloading"
              className={collapsed ? "w-7" : "w-full"}
              classNames={{ track: "bk-update-track", indicator: "bk-update-fill" }}
              isIndeterminate={state.percentage === undefined}
              size="sm"
              value={state.percentage}
            />
          </div>
        </Tooltip>,
      )}
    </div>
  );
};

interface Props {
  collapsed: boolean;
}

/**
 * The sidebar's update banner: the desktop app updating itself.
 *
 * Not in the desktop app's console (a managed server shown in this device's window):
 * there `BApi.updater` is forwarded, and would update the managed server behind the
 * user's back — and the app's own updater lives in the app's own window, not here.
 */
const AppUpdateBanner: React.FC<Props> = ({ collapsed }) => {
  const isPureClient = useIsPureClient();
  const waitingForHost = useRemoteAccessStore((s) => s.context !== "known");

  const sourceRevision = useAppUpdaterStateStore((state) => state.sourceRevision);

  return waitingForHost || isPureClient ? null : (
    <ServerUpdateBanner key={sourceRevision} collapsed={collapsed} />
  );
};

const MANUAL_DISMISS_STORAGE_KEY = "bakabase.manual-update.dismissed";

const readDismissedManualVersion = (): string | null => {
  try {
    return sessionStorage.getItem(MANUAL_DISMISS_STORAGE_KEY);
  } catch {
    return null;
  }
};

const writeDismissedManualVersion = (version: string) => {
  try {
    sessionStorage.setItem(MANUAL_DISMISS_STORAGE_KEY, version);
  } catch {
    // Storage is optional.
  }
};

const ServerUpdateBanner: React.FC<Props> = ({ collapsed }) => {
  const { t } = useTranslation();
  const appUpdaterState = useAppUpdaterStateStore((s) => s);
  const showChangelog = useChangelogModal();
  const isRemoteClient = useIsRemoteClient();
  const localRestart = useUpdateRestart();
  const remoteRestart = useRemoteServerUpdateRestart(appUpdaterState.status);
  const restarting = isRemoteClient ? remoteRestart.restarting : localRestart.restarting;
  const restart = isRemoteClient ? remoteRestart.restart : localRestart.restart;

  const { checking, newVersion, shouldDownload } = useAppVersionCheck(
    appUpdaterState.sourceRevision,
    true,
    appUpdaterState.changingSource ||
      appUpdaterState.status === UpdaterStatus.Running ||
      appUpdaterState.status === UpdaterStatus.PendingRestart,
  );
  const autoStartedRef = useRef<string>();
  const [failedOffer, setFailedOffer] = useState<{ version: string; dismissed: boolean }>();
  const [dismissedManualVersion, setDismissedManualVersion] = useState<string | null>(
    readDismissedManualVersion,
  );
  const { status, failureDismissed } = appUpdaterState;

  // Rechecking an available version can move the updater from Failed back to
  // Idle. That does not mean its download has resumed. Keep Retry until it has.
  useEffect(() => {
    const version = newVersion?.version;

    if (status === UpdaterStatus.Failed && version && version === autoStartedRef.current) {
      setFailedOffer({ version, dismissed: failureDismissed });
    } else if (status !== UpdaterStatus.Idle || failedOffer?.version !== version) {
      setFailedOffer(undefined);
    }
  }, [status, failureDismissed, newVersion?.version, failedOffer?.version]);

  // Auto-start download once a new version is known and we're not already busy.
  useEffect(() => {
    if (!shouldDownload || appUpdaterState.changingSource) return;
    if (!newVersion?.version || autoStartedRef.current === newVersion.version) return;

    const busy =
      status === UpdaterStatus.Running ||
      status === UpdaterStatus.PendingRestart ||
      status === UpdaterStatus.Failed;

    if (busy) return;

    autoStartedRef.current = newVersion.version;
    void startAppUpdate(t);
  }, [shouldDownload, newVersion, status, appUpdaterState.changingSource, t]);

  const hasNewVersion = shouldDownload && Boolean(newVersion?.version);
  const manualOnly = Boolean(newVersion?.manualUpdateOnly);

  let viewState: AppUpdateBannerViewState;

  if (appUpdaterState.changingSource || checking) {
    viewState = { kind: "checking" };
  } else if (manualOnly) {
    viewState =
      newVersion?.version && dismissedManualVersion !== newVersion.version
        ? { kind: "available", version: newVersion.version }
        : { kind: "hidden" };
  } else if (status === UpdaterStatus.PendingRestart) {
    viewState = { kind: "pendingRestart", version: newVersion?.version };
  } else if (
    status === UpdaterStatus.Failed ||
    (status === UpdaterStatus.Idle && failedOffer && failedOffer.version === newVersion?.version)
  ) {
    // Let the user dismiss the failed banner for the current run so a transient
    // network failure doesn't leave a persistent warning icon in the sidebar.
    viewState =
      failureDismissed || failedOffer?.dismissed
        ? { kind: "hidden" }
        : { kind: "failed", error: appUpdaterState.error };
  } else if (
    status === UpdaterStatus.Running ||
    (hasNewVersion && status !== UpdaterStatus.UpToDate)
  ) {
    viewState = {
      kind: "downloading",
      version: newVersion?.version,
      percentage: appUpdaterState.percentage,
    };
  } else {
    viewState = { kind: "hidden" };
  }

  return (
    <AppUpdateBannerView
      collapsed={collapsed}
      remoteRestarting={isRemoteClient && remoteRestart.restarting}
      restartUnconfirmed={isRemoteClient && remoteRestart.timedOut}
      restarting={restarting}
      state={viewState}
      onDismiss={() => {
        if (manualOnly && newVersion?.version) {
          setDismissedManualVersion(newVersion.version);
          writeDismissedManualVersion(newVersion.version);

          return;
        }
        setFailedOffer((offer) => offer && { ...offer, dismissed: true });
        appUpdaterState.dismissFailure();
      }}
      onRestart={restart}
      onRetry={() => void startAppUpdate(t)}
      onShowChangelog={
        newVersion?.version
          ? () =>
              showChangelog(newVersion.version, {
                // Velopack decides updates against the install manifest, so
                // installedVersion is what this update actually moves the user off;
                // runningVersion only differs on a dev build, where it is still a
                // better lower bound than none.
                from: newVersion.installedVersion ?? newVersion.runningVersion,
              })
          : undefined
      }
    />
  );
};

export default AppUpdateBanner;
