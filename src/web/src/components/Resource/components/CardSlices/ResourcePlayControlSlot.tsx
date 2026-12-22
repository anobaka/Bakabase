import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { PlayControlRef } from "@/components/Resource/components/PlayControl";
import type { ResourceSliceProps } from "./types";

import React, { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineCloudDownload, AiOutlineFolderOpen } from "react-icons/ai";

import { useVisibleMedia } from "./useVisibleMedia";

import PlayControl from "@/components/Resource/components/PlayControl";
import { ResourceCardPlaybackButton as PlayButton } from "@/components/Resource/components/PlayControl/PlaybackButtons";
import AcquisitionModal from "@/components/Resource/components/AcquisitionModal";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { Button, Tooltip } from "@/components/bakaui";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { resourceSelectionKey } from "@/features/management/resourceIdentity";
import {
  reloadResourceEntity,
  resolveLatestResource,
  useResourceEntitiesStore,
  useResourceEntityShallowSlice,
  useResourceMediaToken,
} from "@/stores/resourceEntities";

type Props = ResourceSliceProps & { deferMedia?: boolean };

/**
 * Play control / acquisition action slot. Subscribes only to playback-relevant fields
 * (`hasLocalPath`, `path`, `directory`, `isFile`, `displayName`, `playableItems`, `dataStates`,
 * `sourceLinks`) plus `mediaToken`, isolating `PlayControl` from likes/ratings/seenInList/selection.
 */
const ResourcePlayControlSlot = React.forwardRef<PlayControlRef, Props>(
  function ResourcePlayControlSlot({ resourceKey, fallbackResource, deferMedia }, ref) {
    const { t } = useTranslation();
    const api = useResourceApi();
    const owner = useResourceOwner();
    const { createPortal } = useBakabaseContext();

    const current = useResourceEntityShallowSlice(resourceKey, fallbackResource, (r) => ({
      id: r?.id,
      owner: r?.owner,
      hasLocalPath: r?.hasLocalPath,
      path: r?.path,
      directory: r?.directory,
      isFile: r?.isFile,
      displayName: r?.displayName,
      playableItems: r?.playableItems,
      dataStates: r?.dataStates,
      sourceLinks: r?.sourceLinks,
      reloadToken: r?.reloadToken,
    }));

    const token = useResourceMediaToken(resourceKey, fallbackResource);
    const { slice, mediaToken } = useVisibleMedia(current, token, deferMedia);

    const playResource = useMemo(
      () =>
        ({
          id: slice.id ?? 0,
          owner: slice.owner,
          hasLocalPath: !!slice.hasLocalPath,
          path: slice.path,
          directory: slice.directory,
          isFile: !!slice.isFile,
          displayName: slice.displayName,
          playableItems: slice.playableItems,
          dataStates: slice.dataStates,
          sourceLinks: slice.sourceLinks,
          reloadToken: slice.reloadToken,
        }) as ResourceModel,
      [
        slice.id,
        slice.owner,
        slice.hasLocalPath,
        slice.path,
        slice.directory,
        slice.isFile,
        slice.displayName,
        slice.playableItems,
        slice.dataStates,
        slice.sourceLinks,
        slice.reloadToken,
      ],
    );

    const effectiveKey =
      resourceKey ??
      (slice.id != null
        ? resourceSelectionKey({ id: slice.id, owner: slice.owner ?? owner })
        : undefined);

    // Playing updates `playedAt` without needing to refetch covers or rebuild playable items.
    const afterPlaying = useCallback(() => {
      if (effectiveKey === undefined) return;
      const store = useResourceEntitiesStore.getState();

      if (store.entities[effectiveKey]) {
        store.patchOne(effectiveKey, { playedAt: new Date().toISOString() });
      }
    }, [effectiveKey]);

    const onAcquisitionChanged = useCallback(async () => {
      if (slice.id == null) return;
      await reloadResourceEntity(slice.id, {
        api,
        owner: slice.owner ?? owner,
        bustMedia: true,
      });
    }, [slice.id, slice.owner, owner, api]);

    if (slice.id == null) return null;

    if (slice.hasLocalPath) {
      return (
        <PlayControl
          ref={ref}
          PortalComponent={PlayButton}
          afterPlaying={afterPlaying}
          mediaToken={mediaToken}
          resource={playResource}
        />
      );
    }

    // There is nothing to play. What the user wants here is the way to get the files, so
    // the play button's place is taken by the acquisition entry point.
    return (
      <div className="resource-cover-playback">
        <Tooltip
          content={t<string>(
            slice.sourceLinks?.length ? "resource.tip.acquire" : "resource.tip.linkLocalFolder",
          )}
        >
          <Button
            isIconOnly
            className="resource-cover-action-button !p-0"
            onPress={() => {
              const latest = resolveLatestResource(resourceKey, fallbackResource) ?? playResource;

              createPortal(AcquisitionModal, {
                resource: latest,
                onChanged: onAcquisitionChanged,
              });
            }}
          >
            {slice.sourceLinks?.length ? (
              <AiOutlineCloudDownload className={"text-2xl"} />
            ) : (
              <AiOutlineFolderOpen className={"text-2xl"} />
            )}
          </Button>
        </Tooltip>
      </div>
    );
  },
);

const ResourcePlayControlSlotMemo = React.memo(ResourcePlayControlSlot);

ResourcePlayControlSlotMemo.displayName = "ResourcePlayControlSlot";

export default ResourcePlayControlSlotMemo;
