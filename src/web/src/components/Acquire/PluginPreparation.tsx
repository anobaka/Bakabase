import type { PluginUiDescriptor } from "@/stores/plugins";

import { useEffect, useRef } from "react";

import PluginSettings from "@/components/ThirdPartyConfig/PluginSettings";
import { useExHentaiOptionsStore } from "@/stores/options";

export default function PluginPreparation({
  plugin,
  onChanged,
}: {
  plugin: PluginUiDescriptor;
  onChanged?: () => void;
}) {
  const cookie = useExHentaiOptionsStore((state) => state.data.cookie);
  const previous = useRef(cookie);

  useEffect(() => {
    if (previous.current !== cookie) {
      previous.current = cookie;
      onChanged?.();
    }
  }, [cookie]);

  return <PluginSettings plugin={plugin} section="accounts" />;
}
