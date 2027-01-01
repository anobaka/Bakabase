import type { PluginUiDescriptor } from "@/stores/plugins";

import { lazy, Suspense } from "react";

import { presentation, slotOf } from "@/components/PluginHost/contributions";
import { ProviderSlotKind } from "@/stores/plugins";
import { ResourceSource } from "@/sdk/constants";

// These historical tables are optional views for the corresponding registered
// data shapes. Their operations are served by the installed runtime module.
const Purchases = lazy(() => import("./Purchases"));
const Galleries = lazy(() => import("./Galleries"));

function libraryView(plugin: PluginUiDescriptor) {
  const library = presentation(plugin).library;
  const slot = slotOf(plugin, ProviderSlotKind.ResourceSource);

  if (library === "purchases" && slot === ResourceSource.DLsite) return Purchases;
  if (library === "galleries" && slot === ResourceSource.ExHentai) return Galleries;

  return undefined;
}

export const hasPlatformLibrary = (plugin: PluginUiDescriptor) => !!libraryView(plugin);

export default function PlatformLibrary({ plugin }: { plugin: PluginUiDescriptor }) {
  const Library = libraryView(plugin);

  return Library ? (
    <Suspense fallback={null}>
      <Library />
    </Suspense>
  ) : null;
}
