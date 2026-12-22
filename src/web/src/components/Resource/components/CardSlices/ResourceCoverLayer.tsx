import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { IResourceCoverRef } from "@/components/Resource/components/ResourceCover";
import type { ResourceSliceProps, TooltipPlacement } from "./types";

import React, { useCallback, useMemo } from "react";

import { useVisibleMedia } from "./useVisibleMedia";

import ResourceCover from "@/components/Resource/components/ResourceCover";
import ResourceDetailModal from "@/components/Resource/components/DetailModal";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { ResourceStatus } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";
import {
  resolveLatestResource,
  useResourceEntityShallowSlice,
  useResourceMediaToken,
} from "@/stores/resourceEntities";

type Props = ResourceSliceProps & {
  biggerCoverPlacement?: TooltipPlacement;
  deferMedia?: boolean;
  disableCoverClick?: boolean;
};

/**
 * Cover layer slice: subscribes ONLY to cover-relevant fields (`id`, `path`, `status`,
 * `covers`, `dataStates`, `displayName`, `fileName`) and the dedicated `mediaToken`.
 *
 * Updates to likes, seenInList, ratings, pins, properties, or selection never trigger
 * this slice to re-render or remount `<ResourceCover>`.
 */
const ResourceCoverLayer = React.forwardRef<IResourceCoverRef, Props>(function ResourceCoverLayer(
  { resourceKey, fallbackResource, biggerCoverPlacement, deferMedia, disableCoverClick = false },
  ref,
) {
  const { createPortal } = useBakabaseContext();

  const coverFit = useUiOptionsStore((s) => s.data?.resource?.coverFit);
  const disableCoverCarousel = useUiOptionsStore((s) => s.data?.resource?.disableCoverCarousel);
  const disableMediaPreviewer = useUiOptionsStore((s) => s.data?.resource?.disableMediaPreviewer);
  const showBiggerCoverWhileHover = useUiOptionsStore(
    (s) => s.data?.resource?.showBiggerCoverWhileHover,
  );

  const current = useResourceEntityShallowSlice(resourceKey, fallbackResource, (r) => ({
    id: r?.id,
    path: r?.path,
    status: r?.status,
    covers: r?.covers,
    dataStates: r?.dataStates,
    displayName: r?.displayName,
    fileName: r?.fileName,
    reloadToken: r?.reloadToken,
  }));

  const token = useResourceMediaToken(resourceKey, fallbackResource);
  const { slice, mediaToken } = useVisibleMedia(current, token, deferMedia);

  const coverResource = useMemo(
    () =>
      ({
        id: slice.id ?? 0,
        path: slice.path,
        status: slice.status,
        covers: slice.covers,
        dataStates: slice.dataStates,
        displayName: slice.displayName,
        fileName: slice.fileName,
        reloadToken: slice.reloadToken,
      }) as ResourceModel,
    [
      slice.id,
      slice.path,
      slice.status,
      slice.covers,
      slice.dataStates,
      slice.displayName,
      slice.fileName,
      slice.reloadToken,
    ],
  );

  const onCoverClick = useCallback(() => {
    if (disableCoverClick || slice.id == null) return;
    const latest = resolveLatestResource(resourceKey, fallbackResource);

    createPortal(ResourceDetailModal, {
      id: slice.id,
      initialResource: latest,
    });
  }, [disableCoverClick, slice.id, resourceKey, fallbackResource, createPortal]);

  if (slice.id == null) return null;

  return (
    <div
      className={`absolute inset-0 ${
        slice.status === ResourceStatus.Absent
          ? "opacity-50 grayscale"
          : slice.status === ResourceStatus.Unavailable
            ? "opacity-60"
            : ""
      }`}
    >
      <ResourceCover
        ref={ref}
        biggerCoverPlacement={biggerCoverPlacement}
        coverFit={coverFit}
        disableCarousel={disableCoverCarousel}
        disableMediaPreviewer={disableMediaPreviewer}
        mediaToken={mediaToken}
        resource={coverResource}
        showBiggerOnHover={showBiggerCoverWhileHover}
        onClick={onCoverClick}
      />
    </div>
  );
});

const ResourceCoverLayerMemo = React.memo(ResourceCoverLayer);

ResourceCoverLayerMemo.displayName = "ResourceCoverLayer";

export default ResourceCoverLayerMemo;
