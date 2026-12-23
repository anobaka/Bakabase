import type { MutableRefObject } from "react";
import type { Resource } from "@/core/models/Resource";

import React, { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuStar, LuThumbsUp } from "react-icons/lu";

import ListAppearanceIndicator from "./ListAppearanceIndicator";
import { burstLikeConfetti } from "./likeConfetti";

import { Button, Popover, Rating } from "@/components/bakaui";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { ResourceProperty } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";

function useEngagementDisabled() {
  const owner = useResourceOwner();

  return (
    !!owner &&
    !owner.isLocal &&
    (!owner.available || owner.metadata?.denied || owner.metadata?.sync.paused)
  );
}

function useIncrementLike(
  resourceId: number,
  onLikeCount?: (count: number) => void,
  sharedQueueRef?: MutableRefObject<Promise<void>>,
) {
  const api = useResourceApi();
  const localQueueRef = useRef(Promise.resolve());
  const queueRef = sharedQueueRef ?? localQueueRef;

  if (!onLikeCount) return undefined;

  return (event?: { target?: EventTarget | null }) => {
    burstLikeConfetti(event?.target);
    // Queue every press and apply the authoritative counts in the same order.
    queueRef.current = queueRef.current
      .then(async () => {
        const result = await api.resource.incrementResourceLikeCount(resourceId);

        if (!result.code && result.data != null) onLikeCount(result.data);
      })
      .catch(() => {}); // The SDK reports request failures.
  };
}

function useDecrementLike(
  resourceId: number,
  onLikeCount?: (count: number) => void,
  sharedQueueRef?: MutableRefObject<Promise<void>>,
) {
  const api = useResourceApi();
  const localQueueRef = useRef(Promise.resolve());
  const queueRef = sharedQueueRef ?? localQueueRef;

  if (!onLikeCount) return undefined;

  return () => {
    // Queue every right-click on the same chain so rapid +/- updates stay ordered.
    queueRef.current = queueRef.current
      .then(async () => {
        const result = await api.resource.decrementResourceLikeCount(resourceId);

        if (!result.code && result.data != null) onLikeCount(result.data);
      })
      .catch(() => {}); // The SDK reports request failures.
  };
}

export const CoverLikeCountBadge = React.memo(function CoverLikeCountBadge({
  count,
  disabled,
  onPress,
  onDecrement,
}: {
  count: number;
  disabled?: boolean;
  onPress?: (event?: { target?: EventTarget | null }) => void;
  onDecrement?: () => void;
}) {
  const { t } = useTranslation();

  if (count <= 0) return null;

  const content = (
    <>
      <LuThumbsUp aria-hidden className="text-warning" />
      <span>{count}</span>
    </>
  );

  if (!onPress) {
    const label = t<string>("resource.detail.likes", { count });

    return (
      <span
        aria-label={label}
        className="resource-cover-badge resource-cover-like-badge"
        role="img"
        title={label}
      >
        {content}
      </span>
    );
  }

  const likeLabel = t<string>("resource.coverEngagement.addLike", { count });

  return (
    <Button
      aria-label={likeLabel}
      className="resource-cover-badge resource-cover-like-badge"
      isDisabled={disabled}
      size="sm"
      title={likeLabel}
      onContextMenu={(event) => {
        if (!onDecrement) return;
        event.preventDefault();
        event.stopPropagation();
        if (!disabled) onDecrement();
      }}
      onPress={onPress}
    >
      {content}
    </Button>
  );
});

export const CoverRatingAndAppearance = React.memo(function CoverRatingAndAppearance({
  resource,
  rating,
  reload,
  onLikeCount,
  likeWritesRef,
}: {
  resource: Resource;
  rating?: number;
  reload: () => Promise<void>;
  onLikeCount?: (count: number) => void;
  likeWritesRef?: MutableRefObject<Promise<void>>;
}) {
  const { t } = useTranslation();
  const api = useResourceApi();
  const disabled = useEngagementDisabled();
  const hideRating = useUiOptionsStore((s) => s.data.resource?.hideCoverRating);
  const hideLikeCount = useUiOptionsStore((s) => s.data.resource?.hideCoverLikeCount);
  const hideLikeButton = useUiOptionsStore((s) => s.data.resource?.hideCoverLikeButton);
  const hideSeen = useUiOptionsStore((s) => s.data.resource?.hideCoverSeenInList);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [savingRating, setSavingRating] = useState(false);
  const ratingLabel = t<string>("resource.detailLayout.section.rating");
  const addLike = useIncrementLike(resource.id, onLikeCount, likeWritesRef);
  const removeLike = useDecrementLike(resource.id, onLikeCount, likeWritesRef);

  const saveRating = async (value: number) => {
    setRatingOpen(false);
    setSavingRating(true);
    try {
      const result = await api.resource.putResourcePropertyValue(resource.id, {
        isBizValue: false,
        isCustomProperty: false,
        propertyId: ResourceProperty.Rating,
        value: value ? String(value) : undefined,
      });

      if (!result.code) await reload();
    } catch {
      /* The SDK reports request failures. */
    } finally {
      setSavingRating(false);
    }
  };

  const likeCount = resource.likeCount ?? 0;
  const showLikeCountBadge = !hideLikeCount && likeCount > 0;

  return (
    <>
      {!hideRating && (
        <Popover
          placement="bottom-start"
          trigger={
            <Button
              aria-label={ratingLabel}
              className="resource-cover-badge"
              isDisabled={disabled || savingRating}
              size="sm"
              title={ratingLabel}
            >
              <LuStar aria-hidden className="text-warning" />
              {rating != null && rating > 0 ? rating : null}
            </Button>
          }
          visible={ratingOpen}
          onVisibleChange={setRatingOpen}
        >
          <div aria-label={ratingLabel} className="px-1 py-2" role="radiogroup">
            <Rating allowHalf value={rating ?? 0} onChange={saveRating} />
          </div>
        </Popover>
      )}
      {!hideSeen && (
        <ListAppearanceIndicator className="resource-cover-badge" seen={!!resource.seenInList} />
      )}
      {showLikeCountBadge && (
        <CoverLikeCountBadge
          count={likeCount}
          disabled={disabled}
          onDecrement={hideLikeButton ? undefined : removeLike}
          onPress={hideLikeButton ? undefined : addLike}
        />
      )}
    </>
  );
});

export function CoverLikeIcon() {
  return <LuThumbsUp aria-hidden />;
}

export const CoverLikeButton = React.memo(function CoverLikeButton({
  resource,
  onLikeCount,
  likeWritesRef,
}: {
  resource: Resource;
  onLikeCount: (count: number) => void;
  likeWritesRef?: MutableRefObject<Promise<void>>;
}) {
  const { t } = useTranslation();
  const disabled = useEngagementDisabled();
  const hideLikeButton = useUiOptionsStore((s) => s.data.resource?.hideCoverLikeButton);
  const hideLikeCount = useUiOptionsStore((s) => s.data.resource?.hideCoverLikeCount);
  const likeCount = resource.likeCount ?? 0;
  const likeLabel = t<string>("resource.coverEngagement.addLike", { count: likeCount });
  const addLike = useIncrementLike(resource.id, onLikeCount, likeWritesRef);
  const removeLike = useDecrementLike(resource.id, onLikeCount, likeWritesRef);

  // When the like count badge is already shown at the end of the top-left cluster,
  // it acts as the interactive like button so there is no duplicate thumbs-up pill.
  if (hideLikeButton || (!hideLikeCount && likeCount > 0)) return null;

  return (
    <Button
      isIconOnly
      aria-label={likeLabel}
      className="resource-cover-badge resource-cover-like-badge resource-cover-like"
      isDisabled={disabled}
      size="sm"
      title={likeLabel}
      onContextMenu={(event) => {
        if (!removeLike) return;
        event.preventDefault();
        event.stopPropagation();
        if (!disabled) removeLike();
      }}
      onPress={addLike}
    >
      <CoverLikeIcon />
    </Button>
  );
});
