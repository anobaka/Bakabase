import type { KeyboardEvent } from "react";
import type { NavigationMenuItem } from "./navigationLayout";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { LuSearch, LuX } from "react-icons/lu";

import styles from "./index.module.scss";

import { usePluginsStore, PluginCapabilityFlags } from "@/stores/plugins";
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

// Keep previous labels and everyday intent keywords searchable after renaming pages.
type RouteSearchMeta = {
  previousKey?: string;
  hintKey?: string;
  keywords: string[];
};

const routeSearchMeta: Record<string, RouteSearchMeta> = {
  "/": {
    hintKey: "mainNavigation.hint.dashboard",
    keywords: ["首页", "概览", "仪表板", "新手", "home", "dashboard", "overview", "start"],
  },
  "/resource": {
    hintKey: "mainNavigation.hint.resource",
    keywords: [
      "作品",
      "资源",
      "封面",
      "播放",
      "浏览",
      "筛选",
      "搜索",
      "番剧",
      "电影",
      "漫画",
      "library",
      "browse",
      "cover",
      "play",
      "boss key",
      "隐藏封面",
    ],
  },
  "/media-library": {
    hintKey: "mainNavigation.hint.mediaLibrary",
    keywords: ["媒体库", "分类", "库", "media library", "categories"],
  },
  "/path-mark-config": {
    previousKey: "menu.mediaLibraryConfiguration",
    hintKey: "mainNavigation.hint.pathMarkConfig",
    keywords: [
      "收录",
      "归类",
      "添加文件夹",
      "导入",
      "扫描",
      "路径标记",
      "import",
      "folder",
      "scan",
      "path mark",
    ],
  },
  "/path-marks": {
    previousKey: "menu.previous.paths",
    hintKey: "mainNavigation.hint.pathMarks",
    keywords: ["已配置规则", "路径标记", "规则", "同步", "rules", "path marks", "sync"],
  },
  "/resource-profile": {
    previousKey: "menu.previous.resourceProfile",
    hintKey: "mainNavigation.hint.resourceProfile",
    keywords: [
      "资源方案",
      "资源扩展",
      "资源扩展设置",
      "资源档案",
      "配置方案",
      "刮削",
      "增强器",
      "元数据",
      "播放器",
      "potplayer",
      "mpv",
      "iina",
      "vlc",
      "tmdb",
      "scraper",
      "enhancer",
      "player",
      "profile",
      "metadata",
    ],
  },
  "/customproperty": {
    hintKey: "mainNavigation.hint.customProperty",
    keywords: ["自定义属性", "标签", "评分", "作者", "字段", "tags", "rating", "author", "property"],
  },
  "/cache": {
    hintKey: "mainNavigation.hint.cache",
    keywords: [
      "缓存",
      "空间",
      "清理",
      "缩略图",
      "封面缓存",
      "临时文件",
      "磁盘",
      "cache",
      "storage",
      "cleanup",
      "thumbnail",
    ],
  },
  "/collections": {
    hintKey: "mainNavigation.hint.collections",
    keywords: ["集合", "片单", "合集", "专题", "collection", "list"],
  },
  "/bulk-modification": {
    hintKey: "mainNavigation.hint.bulkModification",
    keywords: ["批量修改", "批量编辑", "批处理", "加标签", "删除", "bulk", "batch", "edit"],
  },
  "/comparison": {
    hintKey: "mainNavigation.hint.comparison",
    keywords: ["去重", "重复", "对比", "相似度", "duplicate", "dedupe", "compare"],
  },
  "/acquisitions": {
    hintKey: "mainNavigation.hint.acquisitions",
    keywords: [
      "获取资源",
      "下载",
      "bt",
      "磁力",
      "种子",
      "直链",
      "网盘",
      "download",
      "torrent",
      "magnet",
      "acquisition",
    ],
  },
  "/downloader": {
    hintKey: "mainNavigation.hint.downloader",
    keywords: [
      "站点下载",
      "下载中心",
      "下载器",
      "downloader",
      "site",
    ],
  },
  "/file-processor": {
    hintKey: "mainNavigation.hint.fileProcessor",
    keywords: ["文件处理器", "重命名", "改名", "解压", "整理", "删文件", "rename", "extract", "unzip"],
  },
  "/file-mover": {
    hintKey: "mainNavigation.hint.fileMover",
    keywords: ["文件移动", "移动器", "整理目录", "move", "organize"],
  },
  "/resource-naming": {
    hintKey: "mainNavigation.hint.resourceNaming",
    keywords: ["资源命名", "资源文件夹命名", "重命名", "改名", "规范命名", "folder naming", "rename"],
  },
  "/file-name-modifier": {
    hintKey: "mainNavigation.hint.fileNameModifier",
    keywords: ["文件名修改", "文件名修改器", "批量改名", "正则改名", "filename", "rename", "regex"],
  },
  "/text": {
    keywords: ["文本处理", "包装器", "标准化", "text", "wrapper"],
  },
  "/alias": {
    keywords: ["别名", "同义词", "合并标签", "alias", "synonym"],
  },
  "/extension-group": {
    keywords: ["类型分组", "文件类型分组", "扩展名", "格式", "extension", "file type"],
  },
  "/configuration": {
    hintKey: "mainNavigation.hint.configuration",
    keywords: [
      "系统设置",
      "配置",
      "代理",
      "proxy",
      "语言",
      "主题",
      "数据路径",
      "迁移",
      "备份",
      "线程",
      "settings",
      "language",
      "backup",
    ],
  },
  "/third-party-configuration": {
    hintKey: "mainNavigation.hint.thirdParty",
    keywords: ["第三方配置", "cookie", "账号", "登录", "steam"],
  },
  "/background-task": {
    hintKey: "mainNavigation.hint.backgroundTask",
    keywords: ["后台任务", "进度", "暂停", "队列", "tasks", "jobs", "queue"],
  },
  "/federation/devices": {
    hintKey: "mainNavigation.hint.devices",
    keywords: ["设备管理", "多设备", "配对", "连接", "nas", "远程", "devices", "pairing"],
  },
  "/data-sync": {
    hintKey: "mainNavigation.hint.dataSync",
    keywords: ["数据同步", "多设备同步", "sync"],
  },
  "/ai/chat": {
    hintKey: "mainNavigation.hint.aiChat",
    keywords: ["ai", "小baka", "对话", "聊天", "助手", "chat", "assistant"],
  },
  "/ai/configuration": {
    hintKey: "mainNavigation.hint.aiConfig",
    keywords: [
      "mcp",
      "ai配置",
      "ai接入",
      "claude",
      "cursor",
      "chatgpt",
      "cherry studio",
      "开放接口",
      "大模型",
      "llm",
      "streamable http",
      "connect ai",
      "mcp server",
    ],
  },
  "/log": {
    keywords: ["日志", "报错", "诊断", "log", "troubleshoot"],
  },
  "/profiler": {
    keywords: ["性能分析", "性能分析器", "卡顿", "profiler", "performance"],
  },
};

export function matchesNavigationQuery(
  page: NavigationPage,
  needle: string,
  t: (key: string) => string,
): boolean {
  if (!needle) return true;
  const meta = routeSearchMeta[page.path];
  const capability = ({
    "/downloader": PluginCapabilityFlags.Downloader,
    "/resource-profile": PluginCapabilityFlags.Enhancer,
    "/platform-holdings": PluginCapabilityFlags.PlatformHoldings,
    "/subscription": PluginCapabilityFlags.Subscription,
    "/post-parser": PluginCapabilityFlags.PostParser,
    "/third-party-configuration": PluginCapabilityFlags.AuthHttp,
    "/plugins": PluginCapabilityFlags.None,
  } as Record<string, number>)[page.path];
  const plugins = capability == null ? [] : usePluginsStore.getState().descriptors
    .filter((plugin) => !capability || (plugin.capabilities & capability))
    .flatMap((plugin) => [plugin.name, plugin.effectiveDisplayName, plugin.id]);
  const candidates = [
    ...plugins,
    page.item.label,
    page.parent?.label,
    page.path,
    meta?.previousKey ? t(meta.previousKey) : undefined,
    meta?.hintKey ? t(meta.hintKey) : undefined,
    ...(meta?.keywords ?? []),
  ];

  return candidates.some((text) => text?.toLocaleLowerCase().includes(needle));
}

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
    ? pages.filter((page) => matchesNavigationQuery(page, needle, (key) => t<string>(key)))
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
            const hintKey = routeSearchMeta[page.path]?.hintKey;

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
                <div className={styles.resultText}>
                  <span className={styles.resultLabel}>{page.item.label}</span>
                  {hintKey && <span className={styles.resultHint}>{t(hintKey)}</span>}
                </div>
                <small>{page.parent?.label ?? t("mainNavigation.topLevel")}</small>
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
