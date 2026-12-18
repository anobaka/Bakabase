"use client";

import type { BakabaseInfrastructuresComponentsAppModelsResponseModelsAppInfo } from "@/sdk/Api";
import type { SettingItem } from "@/pages/configuration/components/SettingsSection";

import React from "react";
import { useTranslation } from "react-i18next";
import { LuInfo } from "react-icons/lu";

import AppVersionPanel from "./AppVersionPanel";
import { useUpdateSourceSetting } from "./UpdateSourceEditor";

import { useAppVersionCheck } from "@/stores/appVersionChecks";
import { Switch } from "@/components/bakaui-next/base";
import { startAppUpdate, useAppUpdaterStateStore } from "@/stores/appUpdaterState";
import { useIsPureClient, useIsRemoteClient, useRemoteAccessStore } from "@/stores/remoteAccess";
import { useAppOptionsStore } from "@/stores/options";
import SettingsSection from "@/pages/configuration/components/SettingsSection";
import { isDesktopAppWindow } from "@/utils/clientSurface";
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

  const updateBusy =
    appUpdaterState.status === UpdaterStatus.Running ||
    (isRemoteClient ? remoteRestart.restarting : restarting);
  const updateSourceSetting = useUpdateSourceSetting({
    localDesktop: localDesktop && isDesktopAppWindow(),
    busy: updateBusy,
    pendingRestart: appUpdaterState.status === UpdaterStatus.PendingRestart,
  });

  const { checking, newVersion, checkErrorKey, checkNow } = useAppVersionCheck(
    appUpdaterState.sourceRevision,
    false,
  );

  const betaLabel = t<string>("configuration.appInfo.preReleaseChannel");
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
        "更新",
        "应用更新",
        "版本",
        "最新",
      ],
      render: () => (
        <AppVersionPanel
          checkErrorKey={checkErrorKey}
          checking={checking}
          newVersion={newVersion}
          percentage={appUpdaterState.percentage}
          remoteRestarting={isRemoteClient && remoteRestart.restarting}
          restartUnconfirmed={isRemoteClient && remoteRestart.timedOut}
          restarting={isRemoteClient ? remoteRestart.restarting : restarting}
          status={appUpdaterState.status}
          updateErrorKey={describeUpdateError(appUpdaterState.error)?.messageKey}
          version={appInfo.coreVersion}
          onCheck={() => void checkNow()}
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
    {
      id: "preReleaseChannel",
      label: betaLabel,
      tip: t<string>("configuration.others.enablePreRelease.tip"),
      keywords: [
        "receive beta updates",
        "beta channel",
        "pre-release",
        "prerelease",
        "接收测试版更新",
        "测试版本渠道",
        "预发布",
      ],
      render: () => (
        <Switch
          aria-label={betaLabel}
          isDisabled={updateBusy || appUpdaterState.changingSource}
          isSelected={appOptions.enablePreReleaseChannel}
          onValueChange={(checked) =>
            applyPatches(
              BApi.options.patchAppOptions,
              { enablePreReleaseChannel: checked },
              () => void checkNow(checked),
            )
          }
        />
      ),
    },
  ];

  if (updateSourceSetting) items.push(updateSourceSetting);

  return (
    <SettingsSection
      icon={<LuInfo aria-hidden />}
      items={items}
      keywords={["about", "关于"]}
      query={query}
      title={t(isPureClient ? "configuration.appInfo.title.server" : "configuration.appInfo.title")}
    />
  );
};

AppInfo.displayName = "AppInfo";

export default AppInfo;
