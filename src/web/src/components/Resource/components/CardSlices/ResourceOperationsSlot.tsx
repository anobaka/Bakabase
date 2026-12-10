import type { RefObject } from "react";
import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { ResourceCardSelectionContext, ResourceSliceProps } from "./types";

import React, { useCallback, useMemo } from "react";

import Operations from "@/components/Resource/components/Operations";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import {
  reloadResourceEntity,
  useResourceEntityShallowSlice,
} from "@/stores/resourceEntities";

type Props = ResourceSliceProps & {
  sourceTabId?: string;
  sourceTabName?: string;
  selectionContextRef?: RefObject<ResourceCardSelectionContext>;
  onResourcesDeleted?: (ids: number[]) => any;
};

/**
 * Top-right hover operations slot. Subscribes only to fields needed by the operations menu
 * (`id`, `pinned`, `path`, `directory`, `isFile`, `displayName`, `hasLocalPath`, `status`,
 * `filesMissing`, `hasCacheData`, `playableItems`), keeping it untouched on likes/seenInList.
 */
const ResourceOperationsSlot = React.memo(function ResourceOperationsSlot({
  resourceKey,
  fallbackResource,
  sourceTabId,
  sourceTabName,
  selectionContextRef,
  onResourcesDeleted,
}: Props) {
  const api = useResourceApi();
  const owner = useResourceOwner();

  const slice = useResourceEntityShallowSlice(resourceKey, fallbackResource, (r) => ({
    id: r?.id,
    owner: r?.owner,
    pinned: r?.pinned,
    path: r?.path,
    directory: r?.directory,
    isFile: r?.isFile,
    displayName: r?.displayName,
    hasLocalPath: r?.hasLocalPath,
    status: r?.status,
    filesMissing: r?.filesMissing,
    hasCacheData: (r?.dataStates?.length ?? 0) > 0,
    playableItems: r?.playableItems,
  }));

  const operationsResource = useMemo(
    () =>
      ({
        id: slice.id ?? 0,
        owner: slice.owner,
        pinned: !!slice.pinned,
        path: slice.path,
        directory: slice.directory,
        isFile: !!slice.isFile,
        displayName: slice.displayName,
        hasLocalPath: !!slice.hasLocalPath,
        status: slice.status,
        filesMissing: slice.filesMissing,
        dataStates: slice.hasCacheData ? ([{}] as ResourceModel["dataStates"]) : [],
        playableItems: slice.playableItems,
      }) as ResourceModel,
    [
      slice.id,
      slice.owner,
      slice.pinned,
      slice.path,
      slice.directory,
      slice.isFile,
      slice.displayName,
      slice.hasLocalPath,
      slice.status,
      slice.filesMissing,
      slice.hasCacheData,
      slice.playableItems,
    ],
  );

  const reload = useCallback(
    async (_ct?: AbortSignal, options?: { bustMedia?: boolean }) => {
      if (slice.id == null) return;
      await reloadResourceEntity(slice.id, {
        api,
        owner: slice.owner ?? owner,
        bustMedia: options?.bustMedia,
      });
    },
    [slice.id, slice.owner, owner, api],
  );

  const handleDeleted = useCallback(
    (ids: number[]) => {
      if (selectionContextRef?.current) {
        selectionContextRef.current.onResourcesDeleted(slice.owner ?? owner, ids);
      } else {
        onResourcesDeleted?.(ids);
      }
    },
    [selectionContextRef, onResourcesDeleted, slice.owner, owner],
  );

  if (slice.id == null) return null;

  return (
    <Operations
      reload={reload}
      resource={operationsResource}
      sourceTabId={sourceTabId}
      sourceTabName={sourceTabName}
      onResourcesDeleted={handleDeleted}
    />
  );
});

ResourceOperationsSlot.displayName = "ResourceOperationsSlot";

export default ResourceOperationsSlot;
