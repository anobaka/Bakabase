import type { TFunction } from "i18next";

// Keep the stored name language-independent for definition sync. A user rename
// is literal, even when it happens to equal a translated category label.
const defaults = new Set([
  "images",
  "video",
  "audio",
  "subtitles",
  "documents",
  "archives",
  "applications",
]);

export const extensionGroupName = (name: string, t: TFunction) => {
  const key = name.startsWith("bakabase:") ? name.slice("bakabase:".length) : "";

  return defaults.has(key) ? t<string>(`extensionGroup.defaults.${key}`) : name;
};
