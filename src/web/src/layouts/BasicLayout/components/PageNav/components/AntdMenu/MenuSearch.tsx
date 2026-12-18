import type { KeyboardEvent } from "react";
import type { NavigationMenuItem } from "./navigationLayout";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { LuSearch, LuX } from "react-icons/lu";

import styles from "./index.module.scss";

import { Button, Input, NavigationIcon } from "@/components/bakaui-next";
import { navigationIcons } from "./navigationIcons";
import { Popover } from "@/components/bakaui";
import {
  matchesPrimaryShortcut,
  primaryShortcutLabel,
  shouldIgnoreGlobalShortcut,
} from "@/core/keyboard";

export type NavigationPage = {
  item: NavigationMenuItem;
  path: string;
  parent?: NavigationMenuItem;
};

// Keep the previous library labels searchable after renaming the three pages.
const previousName: Record<string, string> = {
  "/path-mark-config": "menu.mediaLibraryConfiguration",
  "/path-marks": "menu.previous.paths",
  "/resource-profile": "menu.previous.resourceProfile",
};

// The palette opens only after its button or keyboard shortcut was activated.
function focusSearch(input: HTMLInputElement | null) {
  input?.focus({ preventScroll: true });
}

export default function MenuSearch({
  pages,
  collapsed,
}: {
  pages: NavigationPage[];
  collapsed: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const listId = useId();
  const needle = query.trim().toLocaleLowerCase();
  const results = open
    ? pages.filter(({ item, parent, path }) =>
        [item.label, parent?.label, path, previousName[path] && t<string>(previousName[path])].some(
          (text) => text?.toLocaleLowerCase().includes(needle),
        ),
      )
    : [];
  const cursor = Math.min(highlighted, results.length - 1);

  function changeOpen(next: boolean) {
    setOpen(next);
    if (next) {
      const active = document.activeElement;

      returnFocus.current =
        active instanceof HTMLElement && active !== document.body ? active : trigger.current;
      setQuery("");
      setHighlighted(0);
    }
  }

  useEffect(() => {
    function shortcut(event: globalThis.KeyboardEvent) {
      if (
        !matchesPrimaryShortcut(event, "k") ||
        shouldIgnoreGlobalShortcut(event) ||
        document.querySelector('[aria-modal="true"]')
      )
        return;
      event.preventDefault();
      changeOpen(true);
    }
    // Popover triggers consume key events in their bubbling handlers.
    window.addEventListener("keydown", shortcut, true);

    return () => window.removeEventListener("keydown", shortcut, true);
  }, []);

  useEffect(() => {
    list.current?.children[cursor]?.scrollIntoView?.({ block: "nearest" });
  }, [cursor, query]);

  function goTo(page: NavigationPage) {
    setOpen(false);
    navigate(page.path);
  }

  function dismiss() {
    setOpen(false);
    requestAnimationFrame(() => {
      const target = returnFocus.current?.isConnected ? returnFocus.current : trigger.current;

      target?.focus({ preventScroll: true });
    });
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      setHighlighted(
        Math.max(0, Math.min(results.length - 1, cursor + (event.key === "ArrowDown" ? 1 : -1))),
      );
    } else if (event.key === "Escape") {
      dismiss();
    } else if (event.key === "Enter" && results[cursor]) {
      goTo(results[cursor]);
    } else return;
    event.preventDefault();
  }

  return (
    <Popover
      classNames={{ content: styles.popover }}
      disableAnimation
      shouldCloseOnBlur
      placement={collapsed ? "right-start" : "bottom-start"}
      trigger={
        <Button
          ref={trigger}
          aria-keyshortcuts="Meta+K Control+K"
          aria-label={t("mainNavigation.search")}
          className={styles.searchTrigger}
          size="sm"
          title={t("mainNavigation.search") + " (" + primaryShortcutLabel("K") + ")"}
          intent="ghost"
        >
          <LuSearch aria-hidden />
          {!collapsed && (
            <>
              <span>{t("mainNavigation.search")}</span>
              <kbd>{primaryShortcutLabel("K")}</kbd>
            </>
          )}
        </Button>
      }
      visible={open}
      onOpenChange={changeOpen}
    >
      <div
        aria-label={t("mainNavigation.search")}
        className={`bk-root bk-workspace ${styles.palette}`}
        data-bk-theme="app"
        data-bk-density="standard"
      >
        <div className={styles.searchBar}>
          <Input
            ref={focusSearch}
            aria-activedescendant={cursor < 0 ? undefined : listId + "-" + cursor}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded={open}
            aria-label={t("mainNavigation.search")}
            autoComplete="off"
            placeholder={t("mainNavigation.placeholder")}
            role="combobox"
            startContent={<LuSearch aria-hidden />}
            value={query}
            onKeyDown={handleKey}
            onValueChange={(value) => {
              setQuery(value);
              setHighlighted(0);
            }}
          />
          <Button
            iconOnly
            aria-label={t("Close")}
            className="h-7 w-7 min-w-7"
            size="sm"
            intent="ghost"
            onPress={dismiss}
          >
            <LuX aria-hidden />
          </Button>
        </div>
        <div
          ref={list}
          aria-label={t("mainNavigation.matches")}
          className={styles.results}
          id={listId}
          role="listbox"
        >
          {results.map((page, index) => {
            const icon = navigationIcons[page.parent?.name ?? page.item.name];
            return (
              <Button
                key={page.item.id}
                aria-selected={index === cursor}
                className={styles.result}
                id={listId + "-" + index}
                role="option"
                size="sm"
                tabIndex={-1}
                intent="ghost"
                onPress={() => goTo(page)}
              >
                {icon && <NavigationIcon name={icon} size={18} />}
                <span>{page.item.label}</span>
                <small>{page.parent?.label ?? "Bakabase"}</small>
              </Button>
            );
          })}
        </div>
        {!results.length && (
          <div className={styles.empty} role="status">
            {t("mainNavigation.empty")}
          </div>
        )}
        <div className={styles.hint}>{t("mainNavigation.keys")}</div>
      </div>
    </Popover>
  );
}
