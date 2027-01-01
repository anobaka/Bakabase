import type { PluginUiDescriptor } from "@/stores/plugins";
import type { WorkflowActivityUI } from "./types";

import i18next from "i18next";

import { WorkflowActivityCategory } from "@/sdk/constants";
import { buildContributedEditor } from "@/components/PluginHost/ContributedEditor";
import { presentation, localizedLabel } from "@/components/PluginHost/contributions";
import { usePluginsStore } from "@/stores/plugins";

const entries = new WeakMap<PluginUiDescriptor, Map<string, WorkflowActivityUI<any>>>();

export function contributedActivity(kind: string) {
  for (const plugin of usePluginsStore.getState().descriptors) {
    const activity = plugin.workflowActivities?.find((entry) => entry.activityId === kind);
    const meta = presentation(plugin).activities?.[kind];

    // Server-registered runtime acquisition steps also use these editors.
    if (!activity && (!meta || !kind.startsWith("acquisition."))) continue;
    const cache = entries.get(plugin) ?? new Map<string, WorkflowActivityUI<any>>();

    if (cache.has(kind)) return cache.get(kind);
    const editor = buildContributedEditor(plugin, meta, activity?.configSchema);

    if (!editor) continue;
    const ui: WorkflowActivityUI<Record<string, unknown>> = {
      kind,
      get displayName() {
        return localizedLabel(meta, i18next.language) ?? activity?.label;
      },
      category:
        meta?.category === "transform" || (!meta?.category && activity?.outputTypeId)
          ? WorkflowActivityCategory.Transform
          : WorkflowActivityCategory.Action,
      defaultConfig: editor.defaults,
      parseConfig: editor.parse,
      serializeConfig: editor.serialize,
      isValid: editor.valid,
      ConfigForm: editor.Form,
      Summary: ({ config }) => editor.summary(config),
    };

    cache.set(kind, ui);
    entries.set(plugin, cache);

    return ui;
  }

  return undefined;
}
