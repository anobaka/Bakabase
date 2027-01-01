import type { PluginUiDescriptor } from "@/stores/plugins";
import type { ResourceSourceLink } from "@/core/models/Resource";

import { pluginForSlot, sourcePage } from "@/components/PluginHost/contributions";
import { ProviderSlotKind } from "@/stores/plugins";
import { ResourceSource } from "@/sdk/constants";

type SourceActionTarget = { kind: "web" | "protocol"; href: string };

/** Source keys are identifiers, never arbitrary URLs or commands from the server. */
export function sourceActionTarget(
  source: ResourceSource,
  key: string,
  descriptors?: PluginUiDescriptor[],
): SourceActionTarget | undefined {
  const href = sourcePage(pluginForSlot(ProviderSlotKind.ResourceSource, source, descriptors), key);

  if (href) return { kind: "web", href };
  if (source === ResourceSource.Steam && /^[1-9]\d*$/.test(key)) {
    return { kind: "protocol", href: `steam://rungameid/${key}` };
  }

  return undefined;
}

/** Original-site navigation is metadata, never a playable candidate. */
export function originalSourceActions(
  links: ResourceSourceLink[] | undefined,
  descriptors?: PluginUiDescriptor[],
) {
  const seen = new Set<string>();

  return (links ?? []).flatMap((link) => {
    const action =
      link.source === ResourceSource.Steam && /^[1-9]\d*$/.test(link.sourceKey)
        ? { kind: "web", href: `https://store.steampowered.com/app/${link.sourceKey}/` }
        : sourceActionTarget(link.source, link.sourceKey, descriptors);

    if (!action || action.kind !== "web" || seen.has(action.href)) return [];
    seen.add(action.href);

    return [{ source: link.source, href: action.href }];
  });
}
