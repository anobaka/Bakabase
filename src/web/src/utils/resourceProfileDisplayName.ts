import type { TFunction } from "i18next";

const LEGACY_MIGRATED_PROFILE_RE = /^Profile from (.+)$/;

/**
 * Localizes legacy resource profile names created by V220Migrator (`"Profile from {library}"`)
 * at display time without mutating stored database records, so custom names stay untouched and
 * switching UI languages reflects the active locale immediately.
 */
export function formatResourceProfileName(
  name: string | null | undefined,
  t: TFunction,
): string {
  if (!name) return "";
  const match = LEGACY_MIGRATED_PROFILE_RE.exec(name);

  if (!match) return name;

  return t("resourceProfile.legacyMigratedName", {
    name: match[1],
    defaultValue: name,
  });
}
