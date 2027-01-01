import type { PluginUiDescriptor } from "@/stores/plugins";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, beforeEach } from "vitest";

import { ThirdPartyId, ResourceSource, EnhancerId, PropertyValueScope } from "@/sdk/constants";
import { ProviderSlotKind, usePluginsStore } from "@/stores/plugins";

/** Host browser tests use the actual declarations shipped in each package. */
export function siteFixture(site: ThirdPartyId): PluginUiDescriptor {
  const name = ThirdPartyId[site];
  const slug = name.toLowerCase();
  const isBuiltIn = [ThirdPartyId.Steam, ThirdPartyId.Tmdb].includes(site);
  const bindings = [{ kind: ProviderSlotKind.ThirdParty, slotId: site, isLegacySlot: true }];

  for (const [kind, table] of [
    [ProviderSlotKind.ResourceSource, ResourceSource],
    [ProviderSlotKind.Enhancer, EnhancerId],
    [ProviderSlotKind.PropertyValueScope, PropertyValueScope],
  ] as const) {
    const value = Reflect.get(table, name);

    if (typeof value === "number") bindings.push({ kind, slotId: value, isLegacySlot: true });
  }
  const ui = isBuiltIn
    ? undefined
    : JSON.parse(
        readFileSync(
          resolve(__dirname, "../../../../plugins/Bakabase.Plugins.External", slug, "ui.json"),
          "utf8",
        ),
      );

  return {
    id: (isBuiltIn ? "core." : "bakabase.") + slug,
    name,
    effectiveDisplayName: name,
    publisher: "test",
    version: "1",
    runtimeKind: 1,
    isBuiltIn,
    hasIcon: !isBuiltIn,
    supportsProxy: false,
    capabilities: 0,
    enhancerTargets: [],
    downloaderTaskTypes: [],
    subscriptions: Object.keys(ui?.subscriptions ?? {}).map((kind) => ({ kind, label: kind })),
    workflowActivities: Object.keys(ui?.activities ?? {}).map((activityId) => ({
      activityId,
      label: activityId,
    })),
    workflowItemTypes: [],
    slotBindings: bindings,
    ui,
  } as PluginUiDescriptor;
}

export function withSiteFixtures(...sites: ThirdPartyId[]) {
  const before = usePluginsStore.getState();

  beforeEach(() => usePluginsStore.getState().setDescriptors(sites.map(siteFixture)));
  afterEach(() => usePluginsStore.setState(before, true));
}
