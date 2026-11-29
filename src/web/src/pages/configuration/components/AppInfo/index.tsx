"use client";

import type {
  BakabaseInfrastructuresComponentsAppModelsResponseModelsAppInfo,
  BakabaseInfrastructuresComponentsAppUpgradeAbstractionsAppVersionInfo,
} from "@/sdk/Api";
import type { UpdateErrorMessageKey } from "@/utils/describeUpdateError";
import type { SettingItem } from "@/pages/configuration/components/SettingsSection";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import AppVersionPanel from "./AppVersionPanel";
import { useUpdateSourceSetting } from "./UpdateSourceEditor";

import { startAppUpdate, useAppUpdaterStateStore } from "@/stores/appUpdaterState";
import { useIsPureClient, useIsRemoteClient, useRemoteAccessStore } from "@/stores/remoteAccess";
import { useAppOptionsStore } from "@/stores/options";
import SettingsSection from "@/pages/configuration/components/SettingsSection";
import { describeUpdateError } from "@/utils/describeUpdateError";
import BApi from "@/sdk/BApi";
import { ClientMode, UpdaterStatus } from "@/sdk/constants";
import { useRemoteServerUpdateRestart, useUpdateRestart } from "@/components/UpdateRestart";

interface AppInfoProps {
  appInfo: Partial<BakabaseInfrastructuresComponentsAppModelsResponseModelsAppInfo>;
  applyPatches: <T>(
    api: (patches: T) => Promise<{ code?: number }>,
    patches: T,
    success?: (rsp: unknown) => void,
  ) => void;
  query?: string;
}

const AppInfo: React.FC<AppInfoProps> = ({ appInfo, applyPatches, query }) => {
  const { t } = useTranslation();
  const [newVersion, setNewVersion] =
    useState<BakabaseInfrastructuresComponentsAppUpgradeAbstractionsAppVersionInfo>();
  const appUpdaterState = useAppUpdaterStateStore((state) => state);
  const appOptions = useAppOptionsStore((state) => state.data);
  // Every value in this section is forwarded, so in the desktop app showing a server it
  // manages it describes that server — including the update button, which updates that
  // machine. Saying whose information this is costs a word and prevents the mistake.
  const isPureClient = useIsPureClient();
  const isRemoteClient = useIsRemoteClient();
  const localDesktop = useRemoteAccessStore(
    (state) =>
      state.context === "known" && state.isLocal && state.clientMode === ClientMode.AllInOne,
  );
  const { restarting, restart } = useUpdateRestart();
  const remoteRestart = useRemoteServerUpdateRestart(appUpdaterState.status);

  const updateSourceSetting = useUpdateSourceSetting({
    localDesktop,
    busy: appUpdaterState.status === UpdaterStatus.Running || restarting,
    pendingRestart: appUpdaterState.status === UpdaterStatus.PendingRestart,
  });

  const [checking, setChecking] = useState(true);
  const [checkErrorKey, setCheckError] = useState<
    UpdateErrorMessageKey | "configuration.appInfo.failedToGetLatestVersion"
  >();
  const checkRequestRef = useRef(0);
  const checkingRef = useRef(false);

  const checkNewAppVersion = useCallback(async (supersede = false) => {
    // Normal checks cannot be started twice; a saved channel change must be able
    // to replace an in-flight check for the previous channel.
    if (checkingRef.current && !supersede) return;

    const request = ++checkRequestRef.current;

    checkingRef.current = true;
    setChecking(true);
    setCheckError(undefined);
    try {
      const response = await BApi.updater.getNewAppVersion({ showErrorToast: false });

      if (request !== checkRequestRef.current) return;

      if (response.code || !response.data) {
        setCheckError(
          describeUpdateError(response.message)?.messageKey ??
            "configuration.appInfo.failedToGetLatestVersion",
        );
      } else {
        setNewVersion(response.data);
      }
    } catch (error) {
      if (request !== checkRequestRef.current) return;

      setCheckError(
        describeUpdateError(error)?.messageKey ?? "configuration.appInfo.failedToGetLatestVersion",
      );
    } finally {
      if (request === checkRequestRef.current) {
        checkingRef.current = false;
        setChecking(false);
      }
    }
  }, []);

  useEffect(() => {
    setNewVersion(undefined);
    void checkNewAppVersion();

    return () => {
      ++checkRequestRef.current;
      checkingRef.current = false;
    };
  }, [checkNewAppVersion, appUpdaterState.sourceRevision]);

  const items: SettingItem[] = [
    {
      id: "coreVersion",
      label: t("configuration.appInfo.coreVersion"),
      keywords: [
        "version",
        "build",
        "core",
        "current",
        "核心",
        "当前",
        "update",
        "app updates",
        "upgrade",
        "release",
        "latest",
        "beta",
        "channel",
        "更新",
        "应用更新",
        "版本",
        "最新",
        "测试",
        "渠道",
      ],
      render: () => (
        <AppVersionPanel
          checkErrorKey={checkErrorKey}
          checking={checking}
          enablePreReleaseChannel={appOptions.enablePreReleaseChannel}
          newVersion={newVersion}
          percentage={appUpdaterState.percentage}
          remoteRestarting={isRemoteClient && remoteRestart.restarting}
          restartUnconfirmed={isRemoteClient && remoteRestart.timedOut}
          restarting={isRemoteClient ? remoteRestart.restarting : restarting}
          status={appUpdaterState.status}
          updateErrorKey={describeUpdateError(appUpdaterState.error)?.messageKey}
          version={appInfo.coreVersion}
          onChannelChange={(checked) => {
            applyPatches(
              BApi.options.patchAppOptions,
              { enablePreReleaseChannel: checked },
              () => void checkNewAppVersion(true),
            );
          }}
          onCheck={() => void checkNewAppVersion()}
          onDownload={() => void startAppUpdate(t)}
          onRestart={() => {
            if (isRemoteClient) {
              remoteRestart.restart();
            } else {
              restart();
            }
          }}
        />
      ),
    },
  ];

  if (updateSourceSetting) items.push(updateSourceSetting);

  return (
    <SettingsSection
      items={items}
      keywords={["about", "关于"]}
      query={query}
      title={t(isPureClient ? "configuration.appInfo.title.server" : "configuration.appInfo.title")}
    />
  );
};

AppInfo.displayName = "AppInfo";

export default AppInfo;
