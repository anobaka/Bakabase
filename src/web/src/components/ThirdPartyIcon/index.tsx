import { useTranslation } from "react-i18next";
import { AiOutlineCloudDownload, AiOutlineQuestionCircle } from "react-icons/ai";
import { SiMega } from "react-icons/si";

import { ProviderSlotKind, usePluginsStore } from "@/stores/plugins";
import { iconUrl, pluginForSlot } from "@/components/PluginHost/contributions";
import { CloudDownloadSources, ThirdPartyId } from "@/sdk/constants";
import { getEnumKey } from "@/i18n";
import steamLogo from "@/assets/logo/steam.png";
import tmdbLogo from "@/assets/logo/tmdb.png";
import baiduNetdiskLogo from "@/assets/logo/baidu-netdisk.ico";
import googleDriveLogo from "@/assets/logo/google-drive.svg";
import gofileLogo from "@/assets/logo/gofile.png";
import pikpakLogo from "@/assets/logo/pikpak.png";
import pixeldrainLogo from "@/assets/logo/pixeldrain.png";
import oneDriveLogo from "@/assets/logo/onedrive.svg";
import teraBoxLogo from "@/assets/logo/terabox.png";

const NameIcon: { [key in ThirdPartyId]?: string } = {
  [ThirdPartyId.Tmdb]: tmdbLogo,
  [ThirdPartyId.Steam]: steamLogo,
  [ThirdPartyId.BaiduNetdisk]: baiduNetdiskLogo,
  [ThirdPartyId.GoogleDrive]: googleDriveLogo,
  [ThirdPartyId.Gofile]: gofileLogo,
  [ThirdPartyId.PikPak]: pikpakLogo,
  [ThirdPartyId.Pixeldrain]: pixeldrainLogo,
  [ThirdPartyId.OneDrive]: oneDriveLogo,
  [ThirdPartyId.TeraBox]: teraBoxLogo,
};

type Props = {
  thirdPartyId: ThirdPartyId;
  size?: "sm" | "md" | "lg";
};
const ThirdPartyIcon = ({ thirdPartyId, size }: Props) => {
  const { t } = useTranslation();

  let sizeValue = 18;

  if (size) {
    switch (size) {
      case "sm":
        sizeValue = 18;
        break;
      case "md":
        sizeValue = 24;
        break;
      case "lg":
        sizeValue = 32;
        break;
    }
  }

  const style = {
    width: sizeValue,
    height: sizeValue,
    maxWidth: sizeValue,
    maxHeight: sizeValue,
    objectFit: "contain" as const,
  };

  const plugin = usePluginsStore((s) =>
    pluginForSlot(ProviderSlotKind.ThirdParty, thirdPartyId, s.descriptors),
  );
  const img = iconUrl(plugin) ?? NameIcon[thirdPartyId];

  if (thirdPartyId === ThirdPartyId.Mega)
    return <SiMega className="text-[#d9272e]" style={style} />;

  if (!img) {
    if (CloudDownloadSources.some((source) => source.thirdPartyId === thirdPartyId)) {
      return <AiOutlineCloudDownload style={style} />;
    }

    return <AiOutlineQuestionCircle style={style} />;
  }

  return (
    <img
      alt={
        plugin?.effectiveDisplayName ??
        t<string>(getEnumKey("ThirdPartyId", ThirdPartyId[thirdPartyId]))
      }
      src={img}
      style={style}
    />
  );
};

ThirdPartyIcon.displayName = "ThirdPartyIcon";

export default ThirdPartyIcon;
