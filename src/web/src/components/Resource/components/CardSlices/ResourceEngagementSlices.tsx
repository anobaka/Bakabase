import type { MutableRefObject } from "react";
import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { ResourceSliceProps } from "./types";

import React, { useCallback, useMemo } from "react";

import {
  CoverLikeButton,
  CoverRatingAndAppearance,
} from "@/components/Resource/components/CoverEngagement";
import { createScopePreferenceLookup, resolveScopedValue } from "@/core/models/Resource";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { resourceSelectionKey } from "@/features/management/resourceIdentity";
import { PropertyPool, ResourceProperty } from "@/sdk/constants";
import {
  reloadResourceEntity,
  useResourceEntitiesStore,
  useResourceEntityShallowSlice,
} from "@/stores/resourceEntities";
import { useValueScopePriority } from "@/components/Property/ScopePriority/useScopePriority";

type EngagementBadgesProps = ResourceSliceProps & {
  likeWritesRef: MutableRefObject<Promise<void>>;
};

/**
 * Isolated badge slice for cover rating, like count, and seen-in-list indicator.
 * Liking or seeing a resource ONLY re-renders this tiny slice (plus `ResourceLikeActionButton`),
 * leaving cover images, display properties, play controls, operations, and sibling cards untouched.
 */
export const ResourceEngagementBadges = React.memo(function ResourceEngagementBadges({
  resourceKey,
  fallbackResource,
  likeWritesRef,
}: EngagementBadgesProps) {
  const api = useResourceApi();
  const owner = useResourceOwner();
  const { forProperty: priorityFor, hiddenScopes } = useValueScopePriority();

  const slice = useResourceEntityShallowSlice(resourceKey, fallbackResource, (r) => ({
    id: r?.id,
    owner: r?.owner,
    likeCount: r?.likeCount,
    seenInList: r?.seenInList,
    ratingProperty: r?.properties?.[PropertyPool.Reserved]?.[ResourceProperty.Rating],
    scopePreferences: r?.scopePreferences,
  }));

  const effectiveKey =
    resourceKey ??
    (slice.id != null ? resourceSelectionKey({ id: slice.id, owner: slice.owner ?? owner }) : undefined);

  const onLikeCount = useCallback(
    (count: number) => {
      if (effectiveKey === undefined) return;
      const store = useResourceEntitiesStore.getState();

      if (store.entities[effectiveKey]) {
        store.patchOne(effectiveKey, { likeCount: count });
      } else if (fallbackResource) {
        store.upsertMany([{ ...fallbackResource, likeCount: count }], { mode: "partial" });
      }
    },
    [effectiveKey, fallbackResource],
  );

  const reloadRating = useCallback(async () => {
    if (slice.id == null) return;
    await reloadResourceEntity(slice.id, {
      api,
      owner: slice.owner ?? owner,
      bustMedia: false,
    });
  }, [slice.id, slice.owner, owner, api]);

  const rating = useMemo(
    () =>
      resolveScopedValue(
        slice.ratingProperty?.values,
        priorityFor(PropertyPool.Reserved, ResourceProperty.Rating),
        createScopePreferenceLookup(slice.scopePreferences)(
          PropertyPool.Reserved,
          ResourceProperty.Rating,
        ),
        slice.ratingProperty?.profileScopePriority,
        hiddenScopes,
      )?.bizValue,
    [slice.ratingProperty, priorityFor, hiddenScopes, slice.scopePreferences],
  );

  const engagementResource = useMemo(
    () =>
      ({
        id: slice.id ?? 0,
        owner: slice.owner,
        likeCount: slice.likeCount,
        seenInList: slice.seenInList,
      }) as ResourceModel,
    [slice.id, slice.owner, slice.likeCount, slice.seenInList],
  );

  if (slice.id == null) return null;

  return (
    <CoverRatingAndAppearance
      likeWritesRef={likeWritesRef}
      rating={rating}
      reload={reloadRating}
      resource={engagementResource}
      onLikeCount={onLikeCount}
    />
  );
});

type LikeActionProps = ResourceSliceProps & {
  likeWritesRef: MutableRefObject<Promise<void>>;
};

export const ResourceLikeActionButton = React.memo(function ResourceLikeActionButton({
  resourceKey,
  fallbackResource,
  likeWritesRef,
}: LikeActionProps) {
  const owner = useResourceOwner();
  const slice = useResourceEntityShallowSlice(resourceKey, fallbackResource, (r) => ({
    id: r?.id,
    owner: r?.owner,
    likeCount: r?.likeCount,
  }));

  const effectiveKey =
    resourceKey ??
    (slice.id != null ? resourceSelectionKey({ id: slice.id, owner: slice.owner ?? owner }) : undefined);

  const onLikeCount = useCallback(
    (count: number) => {
      if (effectiveKey === undefined) return;
      const store = useResourceEntitiesStore.getState();

      if (store.entities[effectiveKey]) {
        store.patchOne(effectiveKey, { likeCount: count });
      } else if (fallbackResource) {
        store.upsertMany([{ ...fallbackResource, likeCount: count }], { mode: "partial" });
      }
    },
    [effectiveKey, fallbackResource],
  );

  const likeResource = useMemo(
    () =>
      ({
        id: slice.id ?? 0,
        owner: slice.owner,
        likeCount: slice.likeCount,
      }) as ResourceModel,
    [slice.id, slice.owner, slice.likeCount],
  );

  if (slice.id == null) return null;

  return (
    <CoverLikeButton
      likeWritesRef={likeWritesRef}
      resource={likeResource}
      onLikeCount={onLikeCount}
    />
  );
});
