import type { Resource } from "@/core/models/Resource";

import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuStar, LuThumbsUp } from "react-icons/lu";

import ListAppearanceIndicator from "./ListAppearanceIndicator";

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

export function CoverRatingAndAppearance({
  resource,
  rating,
  reload,
}: {
  resource: Resource;
  rating?: number;
  reload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const api = useResourceApi();
  const disabled = useEngagementDisabled();
  const hideRating = useUiOptionsStore((s) => s.data.resource?.hideCoverRating);
  const hideSeen = useUiOptionsStore((s) => s.data.resource?.hideCoverSeenInList);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [savingRating, setSavingRating] = useState(false);
  const ratingLabel = t<string>("resource.detailLayout.section.rating");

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
              {rating ?? "–"}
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
    </>
  );
}

export function CoverLikeContents({ count }: { count: number }) {
  return (
    <>
      <LuThumbsUp aria-hidden className="text-2xl" />
      {count > 0 && (
        <span aria-hidden className="resource-cover-like-count">
          {count}
        </span>
      )}
    </>
  );
}

export function CoverLikeButton({
  resource,
  onLikeCount,
}: {
  resource: Resource;
  onLikeCount: (count: number) => void;
}) {
  const { t } = useTranslation();
  const api = useResourceApi();
  const disabled = useEngagementDisabled();
  const hideLikes = useUiOptionsStore((s) => s.data.resource?.hideCoverLikes);
  const likeWrites = useRef(Promise.resolve());
  const likeCount = resource.likeCount ?? 0;
  const likeLabel = t<string>("resource.coverEngagement.addLike", { count: likeCount });
  const addLike = () => {
    // Queue every press and apply the authoritative counts in the same order.
    likeWrites.current = likeWrites.current
      .then(async () => {
        const result = await api.resource.incrementResourceLikeCount(resource.id);

        if (!result.code && result.data != null) onLikeCount(result.data);
      })
      .catch(() => {}); // The SDK reports request failures.
  };

  if (hideLikes) return null;

  return (
    <Button
      isIconOnly
      aria-label={likeLabel}
      className="resource-cover-action-button resource-cover-like"
      data-liked={likeCount > 0}
      isDisabled={disabled}
      title={likeLabel}
      variant="light"
      onPress={addLike}
    >
      <CoverLikeContents count={likeCount} />
    </Button>
  );
}
