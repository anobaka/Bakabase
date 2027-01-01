import React from "react";

import { ResourceSource } from "@/sdk/constants";
import { SteamIcon, AigcIcon } from "@/components/SourceIcons";
import { iconUrl, pluginForSlot } from "@/components/PluginHost/contributions";
import { ProviderSlotKind, usePluginsStore } from "@/stores/plugins";

interface Props {
  source: ResourceSource;
  className?: string;
}

const ResourceSourceIcon: React.FC<Props> = ({ source, className = "" }) => {
  const icon = usePluginsStore((s) =>
    iconUrl(pluginForSlot(ProviderSlotKind.ResourceSource, source, s.descriptors)),
  );

  if (source === ResourceSource.Steam) return <SteamIcon className={`text-base ${className}`} />;
  if (source === ResourceSource.Aigc) return <AigcIcon className={`text-base ${className}`} />;

  return icon ? <img alt="" className={`h-[1em] ${className}`} src={icon} /> : null;
};

export default ResourceSourceIcon;
