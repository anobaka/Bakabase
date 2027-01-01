import type { ThirdPartyId } from "@/sdk/constants";
import type { PluginFormFieldSchema, PluginUiDescriptor } from "@/stores/plugins";

import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { ProviderSlotKind, usePluginsStore } from "@/stores/plugins";

export type DownloadTaskUI = {
  icon?: "images" | "list" | "search" | "ranking" | "star";
  label?: string;
  input?: "favorites" | "key" | "keys" | "none";
  optionalKeys?: boolean;
  defaultValue?: string;
  placeholder?: string;
  ffmpeg?: boolean;
};

export type PluginField = PluginFormFieldSchema & {
  labelZh?: string;
  descriptionZh?: string;
  placeholderZh?: string;
  csv?: boolean;
  minimum?: number;
  maximum?: number;
};

export type PluginEditor = {
  label?: string;
  labelZh?: string;
  fields: PluginField[];
  category?: "action" | "transform";
};

/**
 * ui.json is declarative. It may opt in to controls provided by the application,
 * but cannot supply executable markup, API paths or credential store names.
 */
export type PluginPresentation = {
  hint?: string;
  hintZh?: string;
  editor?: "cookieDownloads" | "forum" | "store" | "gallery" | "catalog" | "multiSource";
  providerId?: string;
  groups?: string[];
  library?: "purchases" | "galleries";
  keyFormat?: "numberAndToken" | "prefixedNumber";
  keyPrefixes?: string[];
  sourceUrl?: string;
  domains?: string[];
  sharingDomains?: string[];
  currency?: string;
  subjectTypes?: { value: number; label: string; labelZh?: string }[];
  developing?: boolean;
  tasks?: Record<number, DownloadTaskUI>;
  torrent?: boolean;
  openTarget?: boolean;
  scriptHint?: boolean;
  subscriptions?: Record<string, PluginEditor>;
  activities?: Record<string, PluginEditor>;
};

const empty: PluginPresentation = {};
const parsed = new WeakMap<object, PluginPresentation>();
const textOrAbsent = (value: unknown) => value == null || typeof value === "string";

// A malformed optional manifest must not break the menu or the resource list.
export function presentation(plugin?: PluginUiDescriptor): PluginPresentation {
  const ui: unknown = plugin?.ui;

  if (!ui || typeof ui !== "object" || !("version" in ui) || ui.version !== 1) return empty;
  const previous = parsed.get(ui);

  if (previous) return previous;
  const candidate = ui as PluginPresentation;
  const valid =
    [
      candidate.providerId,
      candidate.library,
      candidate.sourceUrl,
      candidate.editor,
      candidate.hint,
      candidate.hintZh,
      candidate.currency,
    ].every(textOrAbsent) &&
    (candidate.subjectTypes == null ||
      (Array.isArray(candidate.subjectTypes) &&
        candidate.subjectTypes.every(
          (item) =>
            item &&
            Number.isSafeInteger(item.value) &&
            typeof item.label === "string" &&
            textOrAbsent(item.labelZh),
        ))) &&
    [candidate.domains, candidate.sharingDomains, candidate.groups, candidate.keyPrefixes].every(
      (items) =>
        items == null || (Array.isArray(items) && items.every((v) => typeof v === "string")),
    ) &&
    [candidate.openTarget, candidate.torrent, candidate.developing, candidate.scriptHint].every(
      (flag) => flag == null || typeof flag === "boolean",
    ) &&
    (!candidate.tasks ||
      Object.values(candidate.tasks).every(
        (task) =>
          task &&
          typeof task === "object" &&
          [task.ffmpeg, task.optionalKeys].every(
            (flag) => flag == null || typeof flag === "boolean",
          ) &&
          [task.label, task.icon, task.input, task.defaultValue, task.placeholder].every(
            textOrAbsent,
          ),
      )) &&
    [candidate.subscriptions, candidate.activities].every(
      (forms) =>
        !forms ||
        Object.values(forms).every(
          (form) =>
            form &&
            Array.isArray(form.fields) &&
            textOrAbsent(form.label) &&
            textOrAbsent(form.labelZh),
        ),
    );
  const result = valid ? candidate : empty;

  parsed.set(ui, result);

  return result;
}

export function localizedLabel(
  item: { label?: string; labelZh?: string } | undefined,
  language?: string,
) {
  return language === "cn" || language?.startsWith("zh")
    ? (item?.labelZh ?? item?.label)
    : item?.label;
}

export function subscriptionLabel(
  kind: string,
  language?: string,
  descriptors = usePluginsStore.getState().descriptors,
) {
  const plugin = descriptors.find((p) => p.subscriptions?.some((item) => item.kind === kind));

  return (
    localizedLabel(presentation(plugin).subscriptions?.[kind], language) ??
    plugin?.subscriptions?.find((s) => s.kind === kind)?.label
  );
}

export function pluginForSlot(
  kind: number,
  id: number | undefined,
  descriptors: readonly PluginUiDescriptor[] = usePluginsStore.getState().descriptors,
) {
  return id == null
    ? undefined
    : descriptors.find((p) => p.slotBindings?.some((s) => s.kind === kind && s.slotId === id));
}

export function slotOf(plugin: PluginUiDescriptor | undefined, kind: number) {
  return plugin?.slotBindings?.find((s) => s.kind === kind)?.slotId;
}

export function pluginSite(plugin?: PluginUiDescriptor) {
  return slotOf(plugin, ProviderSlotKind.ThirdParty) as ThirdPartyId | undefined;
}

export function sitePresentation(id?: number, plugins?: readonly PluginUiDescriptor[]) {
  return presentation(pluginForSlot(ProviderSlotKind.ThirdParty, id, plugins));
}

export function downloadProvider(
  providerId?: string,
  plugins = usePluginsStore.getState().descriptors,
) {
  if (!providerId) return undefined;

  return plugins.find((p) => presentation(p).providerId === providerId);
}

export function useContributions() {
  const { i18n } = useTranslation();
  const plugins = usePluginsStore((s) => s.descriptors);
  const load = usePluginsStore((s) => s.ensureDescriptorsLoaded);
  const language = i18n?.language;

  useEffect(() => {
    load(language === "cn" || language?.startsWith("zh") ? "zh-CN" : "en-US");
  }, [load, language]);

  return plugins;
}

export function iconUrl(plugin?: PluginUiDescriptor) {
  return plugin?.hasIcon ? `/plugins/${encodeURIComponent(plugin.id)}/icon` : undefined;
}

export function sourcePage(
  plugin: PluginUiDescriptor | undefined,
  key: string,
): string | undefined {
  const ui = presentation(plugin);

  if (typeof ui.sourceUrl !== "string" || !ui.sourceUrl.includes("{key}")) return undefined;
  if (ui.keyFormat === "numberAndToken") {
    if (!/^\d+\/[a-z0-9]+$/i.test(key)) return undefined;
  } else if (
    ui.keyFormat === "prefixedNumber" &&
    /^[a-z]+\d+$/i.test(key) &&
    Array.isArray(ui.keyPrefixes) &&
    ui.keyPrefixes.includes(key.replace(/\d+$/, "").toUpperCase())
  ) {
    key = key.toUpperCase();
  } else return undefined;

  try {
    const url = new URL(ui.sourceUrl.replace("{key}", key));

    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    return undefined;
  }

  return undefined;
}
