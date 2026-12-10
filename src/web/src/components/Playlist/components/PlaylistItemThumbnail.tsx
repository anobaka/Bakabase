"use client";

import type { PlaylistResource } from "../utils";

import { useEffect, useState } from "react";
import { GrResources } from "react-icons/gr";
import { MdAudiotrack, MdImage, MdVideoFile } from "react-icons/md";

import { getResourceCoverUrl } from "../utils";

import { useResourceOwner } from "@/features/management/resourceContext";
import { PlaylistItemType } from "@/sdk/constants";

const ItemTypeIconMap: Record<number, typeof GrResources> = {
  [PlaylistItemType.Resource]: GrResources,
  [PlaylistItemType.Video]: MdVideoFile,
  [PlaylistItemType.Image]: MdImage,
  [PlaylistItemType.Audio]: MdAudiotrack,
};

type Props = {
  resource?: PlaylistResource;
  itemType?: PlaylistItemType;
  size?: "sm" | "md";
  emptyLabel?: string;
};

export default function PlaylistItemThumbnail({
  resource,
  itemType = PlaylistItemType.Resource,
  size = "md",
  emptyLabel,
}: Props) {
  const owner = useResourceOwner();
  const coverUrl = getResourceCoverUrl(resource, owner);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [coverUrl]);

  const Icon = ItemTypeIconMap[itemType] ?? GrResources;
  const boxClass = size === "sm" ? "h-7 w-9 rounded-md" : "h-8 w-11 rounded-md";

  if (coverUrl && !failed) {
    return (
      <div
        className={`${boxClass} relative shrink-0 overflow-hidden border border-default-200/60 bg-default-100`}
      >
        <img
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          src={coverUrl}
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      className={`${boxClass} flex shrink-0 items-center justify-center border border-default-200/60 bg-default-100 text-default-400`}
    >
      {emptyLabel ? (
        <span className="text-[10px] font-medium">{emptyLabel}</span>
      ) : (
        <Icon aria-hidden className={size === "sm" ? "text-sm" : "text-base"} />
      )}
    </div>
  );
}
