import type { TFunction } from "i18next";

import { downloadSourceLabel } from "@/components/DownloadSource";
import { pluginSite, presentation } from "@/components/PluginHost/contributions";
import { usePluginsStore } from "@/stores/plugins";
import { CloudDownloadSources } from "@/sdk/constants";

export const unsupportedDownloadSource = "unsupported";

/** Download Center protocol/site keys and the acquisition-only unsupported source filter. */
export const acquisitionDownloadSources = (plugins = usePluginsStore.getState().descriptors) => [
  "bt",
  "http",
  ...[
    ...new Set([
      ...plugins.flatMap((p) => {
        const site = pluginSite(p);

        return presentation(p).providerId && site != null ? [site] : [];
      }),
      ...CloudDownloadSources.map((source) => source.thirdPartyId),
    ]),
  ]
    .sort((a, b) => a - b)
    .map((id) => `site:${id}`),
  unsupportedDownloadSource,
];

export function normalizeAcquisitionDownloadSource(value: unknown): string | undefined {
  return typeof value === "string" && acquisitionDownloadSources().includes(value)
    ? value
    : undefined;
}

export function acquisitionDownloadSourceLabel(source: string, t: TFunction): string {
  return source === unsupportedDownloadSource
    ? t("acquisition.filters.sourceUnsupported")
    : downloadSourceLabel(source, t);
}
