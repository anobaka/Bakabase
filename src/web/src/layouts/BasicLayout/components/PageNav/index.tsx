"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import {
  LuHelpCircle,
  LuMoon,
  LuMoreHorizontal,
  LuPanelLeftClose,
  LuPanelLeftOpen,
  LuSun,
} from "react-icons/lu";

import MainMenu from "./components/AntdMenu";
import ServerSwitcher from "./components/ServerSwitcher";
import styles from "./index.module.scss";

import { useMediaQuery } from "@/features/federation/map/useMediaQuery";
import AppUpdateBanner from "@/layouts/BasicLayout/components/AppUpdateBanner";
import ResourceUsage from "@/layouts/BasicLayout/components/ResourceUsage";
import { Button, Popover } from "@/components/bakaui";
import { HelpCenterModal } from "@/components/HelpCenter";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import BApi from "@/sdk/BApi";
import { useAppOptionsStore, useUiOptionsStore } from "@/stores/options";
import { UiTheme } from "@/sdk/constants";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import NotificationCenter from "@/components/NotificationCenter";
import { useDataSyncStatusIndicator } from "@/features/data-sync/components/DataSyncStatusIndicator";

const iconButton = "h-8 w-8 min-w-8 rounded-md";
const toolRow = "h-8 w-full justify-start gap-2 rounded-md px-2 text-xs";

export default function Navigation() {
  const { t } = useTranslation();
  const { isDarkMode } = useBakabaseContext();
  const savedCollapsed = useUiOptionsStore((s) => !!s.data.isMenuCollapsed);
  const narrow = useMediaQuery("(max-width: 639px)");
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();
  const collapsed = narrow ? !mobileOpen : savedCollapsed;

  useLayoutEffect(() => {
    setMobileOpen(false);
  }, [pathname, narrow]);
  const [helpVisible, setHelpVisible] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [savingCollapse, setSavingCollapse] = useState(false);
  const [savingTheme, setSavingTheme] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const restoreToggleFocus = useRef(false);
  const syncIndicator = useDataSyncStatusIndicator(collapsed, () => setMoreOpen(false));

  useLayoutEffect(() => {
    if (restoreToggleFocus.current && !savingCollapse) {
      restoreToggleFocus.current = false;
      if (document.activeElement === document.body) {
        toggleRef.current?.focus({ preventScroll: true });
      }
    }
  }, [collapsed, savingCollapse]);

  const toggleCollapsed = async () => {
    restoreToggleFocus.current = true;
    // A narrow window needs room for the page. Never overwrite the desktop preference.
    if (narrow) {
      setMoreOpen(false);
      setMobileOpen(!mobileOpen);

      return;
    }
    setSavingCollapse(true);
    try {
      const options = { isMenuCollapsed: !collapsed };
      const result = await BApi.options.patchUiOptions(options);

      if (!result.code) {
        setMoreOpen(false);
        useUiOptionsStore.getState().update(options);
      }
    } catch {
      // The API client reports write failures. Keep the current layout available for retry.
    } finally {
      setSavingCollapse(false);
    }
  };

  const toggleTheme = async () => {
    setSavingTheme(true);
    try {
      const options = { uiTheme: isDarkMode ? UiTheme.Light : UiTheme.Dark };
      const result = await BApi.options.patchAppOptions(options);

      if (!result.code) {
        useAppOptionsStore.getState().update(options);
        setMoreOpen(false);
      }
    } catch {
      // Apply the theme only after the preference has been saved.
    } finally {
      setSavingTheme(false);
    }
  };

  const foldLabel = t(collapsed ? "mainNavigation.expand" : "mainNavigation.collapse");
  const fold = (
    <Button
      ref={toggleRef}
      isIconOnly
      aria-expanded={!collapsed}
      aria-label={foldLabel}
      className={iconButton}
      isDisabled={savingCollapse}
      size="sm"
      title={foldLabel}
      variant="light"
      onPress={toggleCollapsed}
    >
      {collapsed ? (
        <LuPanelLeftOpen aria-hidden size={16} />
      ) : (
        <LuPanelLeftClose aria-hidden size={16} />
      )}
    </Button>
  );

  const themeLabel = t(isDarkMode ? "mainNavigation.light" : "mainNavigation.dark");
  const theme = (
    <Button
      aria-label={themeLabel}
      className={collapsed ? toolRow : iconButton}
      isDisabled={savingTheme}
      isIconOnly={!collapsed}
      size="sm"
      title={themeLabel}
      variant="light"
      onPress={toggleTheme}
    >
      {isDarkMode ? <LuSun aria-hidden size={16} /> : <LuMoon aria-hidden size={16} />}
      {collapsed && themeLabel}
    </Button>
  );

  const helpLabel = t("helpCenter.button.tooltip");
  const help = (
    <Button
      aria-label={helpLabel}
      className={collapsed ? toolRow : iconButton}
      isIconOnly={!collapsed}
      size="sm"
      title={helpLabel}
      variant="light"
      onPress={() => {
        setMoreOpen(false);
        setHelpVisible(true);
      }}
    >
      <LuHelpCircle aria-hidden size={16} />
      {collapsed && helpLabel}
    </Button>
  );

  return (
    <aside
      className={`${styles.nav} ${collapsed ? styles.collapsed : ""}`}
      data-page-nav={collapsed ? "collapsed" : "expanded"}
    >
      <div className={styles.top}>
        <ServerSwitcher collapsed={collapsed} isDarkMode={isDarkMode} />
      </div>
      <div className={styles.menu}>
        <MainMenu collapsed={collapsed} />
      </div>
      <AppUpdateBanner collapsed={collapsed} />
      <footer aria-label={t("mainNavigation.tools")} className={styles.footer}>
        <ResourceUsage collapsed={collapsed} />
        <div className={styles.opts}>
          {!collapsed && (
            <>
              {fold}
              {theme}
              {syncIndicator}
            </>
          )}
          <NotificationCenter />
          {collapsed ? (
            <>
              <Popover
                isOpen={moreOpen}
                placement="right-end"
                trigger={
                  <Button
                    isIconOnly
                    aria-label={t("mainNavigation.more")}
                    className={iconButton}
                    size="sm"
                    title={t("mainNavigation.more")}
                    variant="light"
                  >
                    <LuMoreHorizontal aria-hidden size={17} />
                  </Button>
                }
                onOpenChange={setMoreOpen}
              >
                <div className="flex w-48 flex-col gap-0.5 p-1">
                  <div className="px-2 pb-1 text-xs font-semibold">{t("mainNavigation.more")}</div>
                  {theme}
                  {syncIndicator}
                  {help}
                  <LanguageSwitcher presentation="inline" />
                </div>
              </Popover>
              {fold}
            </>
          ) : (
            <>
              <LanguageSwitcher presentation="icon" />
              {help}
            </>
          )}
        </div>
      </footer>
      {helpVisible && <HelpCenterModal visible onClose={() => setHelpVisible(false)} />}
    </aside>
  );
}
