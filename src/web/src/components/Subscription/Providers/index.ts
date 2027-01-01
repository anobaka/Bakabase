import type { SubscriptionProviderUI } from "./types";
import type { PluginUiDescriptor } from "@/stores/plugins";

import { SteamOwnedGamesUI } from "./SteamOwnedGames";

import { buildContributedEditor } from "@/components/PluginHost/ContributedEditor";
import { pluginSite, presentation } from "@/components/PluginHost/contributions";
import { usePluginsStore } from "@/stores/plugins";

const forms = new WeakMap<PluginUiDescriptor, Map<string, SubscriptionProviderUI<any>>>();

/** Only an active descriptor may supply an editor. Replacing a descriptor drops its cached forms. */
export function getProviderUI(kind: string): SubscriptionProviderUI<any> | undefined {
  if (kind === SteamOwnedGamesUI.kind) return SteamOwnedGamesUI;
  for (const plugin of usePluginsStore.getState().descriptors) {
    const provider = plugin.subscriptions?.find((s) => s.kind === kind);
    const site = pluginSite(plugin);

    if (!provider || site == null) continue;
    const cache = forms.get(plugin) ?? new Map<string, SubscriptionProviderUI<any>>();

    if (cache.has(kind)) return cache.get(kind);
    const editor = buildContributedEditor(
      plugin,
      presentation(plugin).subscriptions?.[kind],
      provider.targetSchema,
    );

    if (!editor) return undefined;
    const ui: SubscriptionProviderUI<Record<string, unknown>> = {
      kind,
      thirdPartyId: site,
      defaultTarget: editor.defaults,
      parseTarget: editor.parse,
      serializeTarget: editor.serialize,
      isValid: editor.valid,
      Form: editor.Form,
      Summary: ({ target }) => editor.summary(target),
    };

    cache.set(kind, ui);
    forms.set(plugin, cache);

    return ui;
  }

  return undefined;
}

export type { SubscriptionProviderUI } from "./types";
