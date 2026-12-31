"use client";

import type { KeyboardEvent } from "react";
import type { NavigationMenuItem } from "./navigationLayout";
import type { NavigationPage } from "./MenuSearch";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";
import { LuChevronRight, LuFolder, LuPanelLeft } from "react-icons/lu";
import clsx from "clsx";

import { asideMenuConfig } from "./menuConfig";
import { buildVisibleNavigationMenu, mergeNavigationLayout } from "./navigationLayout";
import MenuSearch from "./MenuSearch";
import styles from "./index.module.scss";

import { Button, NavigationIcon } from "@/components/bakaui-next";
import { Popover, Tooltip } from "@/components/bakaui";
import DeprecatedChip from "@/components/Chips/DeprecatedChip";
import { useIsPureClient, useRemoteAccessStore } from "@/stores/remoteAccess";
import { useUiOptionsStore } from "@/stores/options";
import { isPluginSlotActiveInDescriptors, usePluginsStore } from "@/stores/plugins";

import { navigationIcons } from "./navigationIcons";

function RowContent({
  item,
  root,
  compact,
}: {
  item: NavigationMenuItem;
  root?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const icon = navigationIcons[item.name];
  const Icon = item.icon ?? (item.kind === "directory" ? LuFolder : LuPanelLeft);

  return (
    <>
      {root &&
        (icon ? <NavigationIcon name={icon} /> : <Icon aria-hidden className={styles.icon} />)}
      {!compact && (
        <>
          <span
            className={clsx(styles.name, item.isDeprecated && "line-through")}
            title={item.label}
          >
            {item.label}
          </span>
          {item.isBeta && (
            <Tooltip
              content={
                <>
                  {t("BetaFeature.UnstableWarning")}
                  <br />
                  {t("BetaFeature.BackupWarning")}
                </>
              }
            >
              <span className={styles.beta}>{t("Beta")}</span>
            </Tooltip>
          )}
          {item.isDeprecated && <DeprecatedChip />}
          {item.kind === "directory" && <LuChevronRight aria-hidden className={styles.chevron} />}
        </>
      )}
    </>
  );
}

export default function MainMenu({ collapsed = false }: { collapsed?: boolean }) {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const isPureClient = useIsPureClient();
  const isLocalNode = useRemoteAccessStore(
    (state) => state.initialized && (state.federationAvailable ?? state.isLocal),
  );
  const savedLayout = useUiOptionsStore((state) => state.data.navigationLayout);
  const pluginDescriptors = usePluginsStore((state) => state.descriptors);
  const pluginDescriptorsLoaded = usePluginsStore((state) => state.descriptorsLoaded);
  const ensureDescriptorsLoaded = usePluginsStore((state) => state.ensureDescriptorsLoaded);

  useEffect(() => {
    const locale = i18n?.language?.startsWith("zh") || i18n?.language === "cn" ? "zh-CN" : "en-US";

    ensureDescriptorsLoaded(locale);
  }, [ensureDescriptorsLoaded, i18n?.language]);

  const items = useMemo(() => {
    const translate = (key: string) => t<string>(key);
    const layout = mergeNavigationLayout(asideMenuConfig, savedLayout, translate);

    return buildVisibleNavigationMenu(
      asideMenuConfig,
      layout,
      {
        isPureClient,
        isLocalNode: !!isLocalNode && !isPureClient,
        isPluginSlotActive: (slot) =>
          isPluginSlotActiveInDescriptors(
            pluginDescriptors,
            pluginDescriptorsLoaded,
            slot.kind,
            slot.slotId,
          ),
      },
      translate,
    );
  }, [
    savedLayout,
    isPureClient,
    isLocalNode,
    pluginDescriptors,
    pluginDescriptorsLoaded,
    t,
  ]);

  const pages = useMemo(() => {
    const result: NavigationPage[] = [];

    for (const root of items) {
      for (const item of root.children ?? [root]) {
        if (item.path)
          result.push({ item, path: item.path, parent: root.children ? root : undefined });
      }
    }

    return result;
  }, [items]);
  // An editor/detail route belongs to the most specific visible ancestor page.
  const current = pages.reduce<NavigationPage | undefined>((best, page) => {
    if (pathname !== page.path && !pathname.startsWith(page.path + "/")) return best;

    return !best || page.path.length > best.path.length ? page : best;
  }, undefined);
  const currentGroup = current?.parent?.id;
  const [expanded, setExpanded] = useState<string[]>(currentGroup ? [currentGroup] : []);
  const [flyout, setFlyout] = useState<string>();

  const focusFlyout = useRef(false);

  useEffect(() => {
    setFlyout(undefined);
    if (currentGroup && !collapsed) {
      setExpanded((groups) => (groups.includes(currentGroup) ? groups : [...groups, currentGroup]));
    }
  }, [pathname, currentGroup, collapsed]);

  function pageLink(item: NavigationMenuItem, root = false) {
    if (!item.path) return null;
    const compact = root && collapsed;

    return (
      <Link
        key={item.id}
        aria-current={item.id === current?.item.id ? "page" : undefined}
        aria-label={compact ? item.label : undefined}
        className={styles.row}
        data-nav-row=""
        title={item.label}
        to={item.path}
        onClick={() => setFlyout(undefined)}
        onKeyDown={keyNav}
      >
        <RowContent compact={compact} item={item} root={root} />
      </Link>
    );
  }

  function keyNav(event: KeyboardEvent<HTMLElement>) {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const row = event.currentTarget;
    const scope = row.closest<HTMLElement>("[data-nav-list]");

    if (!scope) return;
    const rows = Array.from(scope.querySelectorAll<HTMLElement>("[data-nav-row]"));
    const index = rows.indexOf(row);

    switch (event.key) {
      case "ArrowDown":
        rows[(index + 1) % rows.length]?.focus();
        break;
      case "ArrowUp":
        rows[(index + rows.length - 1) % rows.length]?.focus();
        break;
      case "Home":
        rows[0]?.focus();
        break;
      case "End":
        rows.at(-1)?.focus();
        break;
      case "ArrowRight":
        if (!row.hasAttribute("aria-expanded")) return;
        if (row.getAttribute("aria-expanded") === "false") {
          focusFlyout.current = collapsed;
          row.click();
        } else rows[index + 1]?.focus();
        break;
      case "ArrowLeft": {
        if (flyout) setFlyout(undefined);
        else if (row.getAttribute("aria-expanded") === "true") row.click();
        else {
          const parent = row
            .closest("[data-nav-group]")
            ?.querySelector<HTMLElement>("button[data-nav-row]");

          if (!parent || parent === row) return;
          parent.focus();
        }
        break;
      }
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  function groupRow(item: NavigationMenuItem) {
    const isOpen = collapsed ? flyout === item.id : expanded.includes(item.id);
    const trigger = (
      <Button
        aria-expanded={isOpen}
        aria-label={item.label}
        className={clsx(styles.row, currentGroup === item.id && styles.ancestor)}
        data-nav-row=""
        size="sm"
        title={item.label}
        intent="ghost"
        onKeyDown={keyNav}
        onPress={
          collapsed
            ? undefined
            : () =>
                setExpanded((groups) =>
                  groups.includes(item.id)
                    ? groups.filter((id) => id !== item.id)
                    : [...groups, item.id],
                )
        }
      >
        <RowContent root compact={collapsed} item={item} />
      </Button>
    );

    return (
      <div key={item.id} data-nav-group="">
        {collapsed ? (
          <Popover
            classNames={{ content: styles.popover }}
            disableAnimation
            shouldCloseOnBlur
            placement="right-start"
            trigger={trigger}
            visible={isOpen}
            onOpenChange={(open) => setFlyout(open ? item.id : undefined)}
          >
            <div
              ref={(node) => {
                if (node && focusFlyout.current) {
                  focusFlyout.current = false;
                  node.querySelector<HTMLElement>('[aria-current="page"], [data-nav-row]')?.focus();
                }
              }}
              aria-label={item.label}
              className={clsx("bk-root bk-workspace", styles.flyout)}
              data-bk-theme="app"
              data-bk-density="standard"
              data-nav-list=""
            >
              <div className={styles.flyoutTitle}>{item.label}</div>
              {item.children?.map((child) => pageLink(child))}
            </div>
          </Popover>
        ) : (
          <>
            {trigger}
            {isOpen && (
              <div className={styles.children}>
                {item.children?.map((child) => pageLink(child))}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className={clsx(styles.container, collapsed && styles.compact)}>
      <MenuSearch collapsed={collapsed} pages={pages} />
      <nav aria-label={t("mainNavigation.pages")} className={styles.list} data-nav-list="">
        {items.map((item) => (item.children ? groupRow(item) : pageLink(item, true)))}
      </nav>
    </div>
  );
}
