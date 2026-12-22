import type { CSSProperties } from "react";
import type { BakabaseServiceModelsViewChangelogReleaseViewModel } from "@/sdk/Api";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import BApi from "@/sdk/BApi";

type Pair = [string, string];
export type ArchiveRow = BakabaseServiceModelsViewChangelogReleaseViewModel;
export type Release = {
  version: string;
  date: string;
  channel: "stable" | "beta";
  title: Pair;
  short: Pair;
  intro: Pair;
  demo?: "collection" | "copy" | "marks" | "devices" | "changelog";
  changes: { issue: number; title: Pair; body: Pair }[];
  official: boolean;
  publicVersion?: string;
  gallery?: { key: ArtworkKey; caption: Pair }[];
};

export type ArtworkKey =
  | "library"
  | "cover"
  | "by-file"
  | "by-folder"
  | "mark-preview"
  | "file-groups"
  | "map-cn"
  | "map-en"
  | "downloads"
  | "seasons"
  | "changelog"
  | `gallery:${string}`;

export const artUrl = (key: ArtworkKey) => BApi.changelog.getChangelogIllustrationUrl({ key });

export const artworkStyle = (): CSSProperties =>
  ({
    "--rn-library": `url("${artUrl("library")}")`,
    "--rn-cover": `url("${artUrl("cover")}")`,
  }) as CSSProperties;

export function useCopy() {
  const { t, i18n } = useTranslation();
  const lang: 0 | 1 = i18n.language?.startsWith("en") ? 1 : 0;

  return {
    lang,
    tx: (key: string, options?: Record<string, unknown>) => t<string>(`releaseUI.${key}`, options),
  };
}

// Only for matching archive keys. The server owns ordering and range normalization.
export function archiveKey(version: string) {
  return version.split("+", 1)[0];
}
export const siteUrl = (lang: 0 | 1, version = "") =>
  "https://www.bakabase.com/changelog/" +
  (lang ? "?lang=en" : "") +
  (version ? "#" + encodeURIComponent(version) : "");

export type Highlights = Map<string, Release>;

// The LAN publisher used to archive a build identifier when no notes were supplied.
// Only the complete generated document counts. Preserve every human-written addition.
export function isDeploymentNotice(version: string, markdown: string) {
  const text = markdown.trim().replace(/\r\n/g, "\n");
  const heading = `# Bakabase ${version}\n\n`;

  if (!text.startsWith(heading)) return false;
  const body = text.slice(heading.length);

  return (
    /^本次桌面更新使用已部署的源代码版本 `[0-9a-f]{12}`。$/.test(body) ||
    body ===
      "此版本暂未提供详细更新说明。\n\nDetailed release notes are not available for this version."
  );
}

export async function readHighlights(revalidate = false): Promise<Highlights> {
  const result: Highlights = new Map();

  try {
    const { data } = await BApi.changelog.getChangelogHighlights({
      showErrorToast: false,
      ...(revalidate && { headers: { "Cache-Control": "no-cache" } }),
    });

    // The service validates translation pairs, demo identifiers, dates and channels.
    for (const item of data?.releases ?? []) {
      result.set(item.version, { ...item, official: !!data?.official } as Release);
    }
  } catch {
    // Older hosts and offline feeds still have their original Markdown.
  }

  return result;
}

export function useHighlights() {
  const [highlights, setHighlights] = useState<Highlights>();
  const onRecovered = useCallback((story: Release) => {
    setHighlights((previous) => new Map(previous).set(story.version, story));
  }, []);

  useEffect(() => {
    let cancelled = false;

    void readHighlights().then((data) => {
      if (!cancelled) setHighlights(data);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return { highlights, onRecovered };
}

export function releaseRows(highlights: Highlights): ArchiveRow[] {
  return Array.from(highlights.values(), (r) => ({
    version: r.version,
    prerelease: r.channel === "beta",
    publishedAt: r.date,
  }));
}
