"use client";

import type { SettingItem } from "@/pages/configuration/components/SettingsSection";

import { useTranslation } from "react-i18next";
import { LuSlidersHorizontal } from "react-icons/lu";

import NavigationCustomization from "../NavigationCustomization";

import { CloseBehavior, startupPages } from "@/sdk/constants";
import { useAppOptionsStore, useUiOptionsStore } from "@/stores/options";
import { useShowFloatingAssistant } from "@/core/floatingAssistantPreference";
import BApi from "@/sdk/BApi";
import { RadioGroup, Switch } from "@/components/bakaui-next/base";
import SettingsSection from "@/pages/configuration/components/SettingsSection";

interface FunctionalProps {
  applyPatches: <T>(api: (patches: T) => Promise<{ code?: number }>, patches: T) => void;
  query?: string;
}

const Functional: React.FC<FunctionalProps> = ({ applyPatches, query }) => {
  const { t } = useTranslation();

  const appOptions = useAppOptionsStore((state) => state.data);
  const uiOptions = useUiOptionsStore((state) => state.data);
  const [showFloatingAssistant, setShowFloatingAssistant] = useShowFloatingAssistant();

  const functionSettings: SettingItem[] = [
    {
      id: "navigationLayout",
      label: t("navigationEditor.open.label"),
      tip: t<string>("configuration.functional.navigation.tip"),
      keywords: ["navigation", "sidebar", "menu", "侧栏", "菜单", "布局", "显示", "隐藏"],
      render: () => <NavigationCustomization />,
    },
    {
      id: "showResourceUsage",
      label: t("configuration.functional.showResourceUsage"),
      tip: t<string>("configuration.functional.showResourceUsage.tip"),
      keywords: ["cpu", "memory", "storage", "内存", "空间", "系统占用", "资源占用"],
      render: () => (
        <Switch
          aria-label={t<string>("configuration.functional.showResourceUsage")}
          isSelected={uiOptions.showResourceUsage ?? true}
          onValueChange={(showResourceUsage) =>
            applyPatches(BApi.options.patchUiOptions, { showResourceUsage })
          }
        />
      ),
    },
    {
      id: "showFloatingAssistant",
      label: t("configuration.functional.showFloatingAssistant"),
      tip: t<string>("configuration.functional.showFloatingAssistant.tip"),
      keywords: ["assistant", "mascot", "baka", "floating", "小baka", "悬浮球", "助手"],
      render: () => (
        <Switch
          aria-label={t<string>("configuration.functional.showFloatingAssistant")}
          isSelected={showFloatingAssistant}
          onValueChange={setShowFloatingAssistant}
        />
      ),
    },
    {
      id: "startupPage",
      label: t("configuration.functional.startupPage"),
      keywords: ["startup", "home", "启动页"],
      render: () => {
        return (
          <RadioGroup
            label={t<string>("configuration.functional.startupPage")}
            options={startupPages.map((option) => ({
              value: String(option.value),
              label: t<string>(
                `configuration.functional.startupPage.${option.label.toLowerCase()}`,
              ),
            }))}
            orientation="horizontal"
            value={String(uiOptions.startupPage)}
            onValueChange={(v) => {
              applyPatches(BApi.options.patchUiOptions, {
                startupPage: Number(v),
              });
            }}
          />
        );
      },
    },
    {
      id: "exitBehavior",
      label: t("configuration.functional.exitBehavior"),
      tip: t<string>("configuration.functional.exitBehavior.tip"),
      keywords: ["close", "quit", "exit", "tray", "关闭", "退出", "托盘"],
      render: () => {
        return (
          <RadioGroup
            label={t<string>("configuration.functional.exitBehavior")}
            options={[CloseBehavior.Minimize, CloseBehavior.Exit, CloseBehavior.Prompt].map(
              (behavior) => ({
                value: String(behavior),
                label: t<string>(
                  `configuration.functional.exitBehavior.${CloseBehavior[behavior].toLowerCase()}`,
                ),
              }),
            )}
            orientation="horizontal"
            value={String(appOptions.closeBehavior)}
            onValueChange={(v) => {
              applyPatches(BApi.options.patchAppOptions, {
                closeBehavior: Number(v),
              });
            }}
          />
        );
      },
    },
  ];

  return (
    <SettingsSection
      inlineTips
      icon={<LuSlidersHorizontal aria-hidden />}
      items={functionSettings}
      keywords={["functional", "behaviour", "behavior"]}
      query={query}
      title={t<string>("configuration.functional.title")}
    />
  );
};

Functional.displayName = "Functional";

export default Functional;
