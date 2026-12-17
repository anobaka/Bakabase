import type { CSSProperties } from "react";
import type { BakabaseServiceModelsViewChangelogReleaseViewModel } from "@/sdk/Api";

import { useEffect, useState } from "react";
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

export async function readHighlights(): Promise<Highlights> {
  const result: Highlights = new Map();

  try {
    const { data } = await BApi.changelog.getChangelogHighlights({ showErrorToast: false });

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

  useEffect(() => {
    let cancelled = false;

    void readHighlights().then((data) => {
      if (!cancelled) setHighlights(data);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return highlights;
}

export function releaseRows(highlights: Highlights): ArchiveRow[] {
  return Array.from(highlights.values(), (r) => ({
    version: r.version,
    prerelease: r.channel === "beta",
    publishedAt: r.date,
  }));
}
