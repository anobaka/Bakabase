import type { components } from "@/sdk/BApi2";
import type { IconType } from "react-icons";
import type { PluginUiDescriptor } from "@/stores/plugins";

import { AiOutlineSearch, AiOutlineStar, AiOutlineUnorderedList } from "react-icons/ai";
import { FaImages, FaRankingStar } from "react-icons/fa6";

import { sitePresentation } from "@/components/PluginHost/contributions";

type Form =
  components["schemas"]["Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Input.DownloadTaskAddInputModel"];

export type ThirdPartyFormComponentProps<TEnumType> = {
  type: TEnumType;
  form?: Partial<Form>;
  onChange: (form: Partial<Form>) => void;
  isReadOnly?: boolean;
};

const taskIcons: Record<string, IconType> = {
  star: AiOutlineStar,
  images: FaImages,
  list: AiOutlineUnorderedList,
  ranking: FaRankingStar,
  search: AiOutlineSearch,
};

export function downloadTaskIcon(site: number, task: number, descriptors: PluginUiDescriptor[]) {
  const icon = sitePresentation(site, descriptors).tasks?.[task]?.icon;

  return icon && Object.prototype.hasOwnProperty.call(taskIcons, icon)
    ? taskIcons[icon]
    : undefined;
}

export enum DownloadTaskFieldType {
  Favorites = 1,
  PageRange = 2,
  FfMpegRequired = 3,
  // 4 was LuxRequired (lux was removed); do not reuse.
  Key = 5,
  Keys = 6,
  DownloadPath = 7,
  CheckInterval = 8,
  Checkpoint = 9,
  AutoRetry = 10,
  AllowDuplicate = 11,
  DownloadMode = 12,
}

export type DownloadTaskField = {
  type: DownloadTaskFieldType;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
};

/** Task IDs are server identifiers. A package can add fields without changing the host's enum. */
export function downloadTaskFields(
  site: number,
  type: number,
  descriptors: PluginUiDescriptor[],
): DownloadTaskField[] {
  const ui = sitePresentation(site, descriptors);
  const definition = ui.tasks?.[type];
  const input = definition?.input;
  const F = DownloadTaskFieldType;
  const form: DownloadTaskField[] = [];

  if (definition?.ffmpeg) form.push({ type: F.FfMpegRequired });
  if (input !== "none")
    form.push({
      type: input === "favorites" ? F.Favorites : input === "key" ? F.Key : F.Keys,
      label: definition?.label ?? "Urls",
      placeholder: definition?.placeholder,
      defaultValue: definition?.defaultValue,
    });
  form.push({ type: F.DownloadPath }, { type: F.CheckInterval }, { type: F.PageRange });
  if (ui.torrent) form.push({ type: F.DownloadMode });
  form.push({ type: F.Checkpoint }, { type: F.AutoRetry }, { type: F.AllowDuplicate });

  return form;
}
