import { describe, expect, it } from "vitest";

import { matchesNavigationQuery, type NavigationPage } from "../MenuSearch";

const makePage = (path: string, label: string, parentLabel?: string): NavigationPage => ({
  path,
  item: {
    id: `menu:${path}`,
    kind: "menu",
    name: path,
    path,
    label,
  },
  parent: parentLabel
    ? {
        id: `directory:${parentLabel}`,
        kind: "directory",
        name: parentLabel,
        label: parentLabel,
      }
    : undefined,
});

const t = (key: string) => key;

describe("matchesNavigationQuery", () => {
  it("matches everyday Chinese and English collector intents beyond literal menu labels", () => {
    const profilePage = makePage("/resource-profile", "资源方案", "媒体库");
    const aiConfigPage = makePage("/ai/configuration", "AI 配置", "AI");
    const fileProcessorPage = makePage("/file-processor", "文件处理器", "工具");

    expect(matchesNavigationQuery(profilePage, "刮削", t)).toBe(true);
    expect(matchesNavigationQuery(profilePage, "potplayer", t)).toBe(true);
    expect(matchesNavigationQuery(profilePage, "播放器", t)).toBe(true);
    expect(matchesNavigationQuery(aiConfigPage, "mcp", t)).toBe(true);
    expect(matchesNavigationQuery(aiConfigPage, "claude", t)).toBe(true);
    expect(matchesNavigationQuery(fileProcessorPage, "工具", t)).toBe(true);
    expect(matchesNavigationQuery(fileProcessorPage, "重命名", t)).toBe(true);
    expect(matchesNavigationQuery(fileProcessorPage, "mcp", t)).toBe(false);
  });
});
