import { ThunderboltOutlined } from "@ant-design/icons";
import { BsRegex } from "react-icons/bs";
import { SiKodi } from "react-icons/si";
import { RiRobot2Line } from "react-icons/ri";
import { MdMovie } from "react-icons/md";

import { ProviderSlotKind, usePluginsStore } from "@/stores/plugins";
import { iconUrl, pluginForSlot } from "@/components/PluginHost/contributions";
import { EnhancerId } from "@/sdk/constants.ts";
import Bakabase from "@/assets/logo/bakabase.png";

type Props = {
  id: EnhancerId;
};
const EnhancerIcon = ({ id }: Props) => {
  const icon = usePluginsStore((s) =>
    iconUrl(pluginForSlot(ProviderSlotKind.Enhancer, id, s.descriptors)),
  );

  if (icon) return <img alt="" className="max-h-[16px]" height={16} src={icon} />;

  switch (id) {
    case EnhancerId.Bakabase:
      return <img alt={""} className={"max-h-[16px]"} height={16} src={Bakabase} />;
    case EnhancerId.Regex:
      return <BsRegex className={"text-base"} />;
    case EnhancerId.Kodi:
      return <SiKodi className={"text-base"} />;
    case EnhancerId.Tmdb:
      return <MdMovie className={"text-base"} />;
    case EnhancerId.AI:
      return <RiRobot2Line className={"text-base"} />;
  }

  return <ThunderboltOutlined className={"text-base"} />;
};

EnhancerIcon.displayName = "EnhancerIcon";

export default EnhancerIcon;
