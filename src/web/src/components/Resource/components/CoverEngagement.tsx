import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuEye, LuEyeOff, LuStar, LuThumbsUp } from "react-icons/lu";

import { Button, Popover, Rating } from "@/components/bakaui";
import type { Resource } from "@/core/models/Resource";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { ResourceProperty } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";

type Props = {
  resource: Resource;
  rating?: number;
  onLikeCount: (count: number) => void;
  reload: () => Promise<void>;
};

export default function CoverEngagement({ resource, rating, onLikeCount, reload }: Props) {
  const { t } = useTranslation();
  const api = useResourceApi();
  const owner = useResourceOwner();
  const disabled =
    !!owner &&
    !owner.isLocal &&
    (!owner.available || owner.metadata?.denied || owner.metadata?.sync.paused);
  const hideRating = useUiOptionsStore((s) => s.data.resource?.hideCoverRating);
  const hideLikes = useUiOptionsStore((s) => s.data.resource?.hideCoverLikes);
  const hideSeen = useUiOptionsStore((s) => s.data.resource?.hideCoverSeenInList);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [savingRating, setSavingRating] = useState(false);
  const likeWrites = useRef(Promise.resolve());
  const likeCount = resource.likeCount ?? 0;
  const likeLabel = t<string>("resource.coverEngagement.addLike", { count: likeCount });
  const ratingLabel = t<string>("resource.detailLayout.section.rating");
  const seenLabel = t<string>(
    resource.seenInList ? "resource.seenInList.yes" : "resource.seenInList.no",
  );

  const addLike = () => {
    // Queue every press and apply the authoritative counts in the same order.
    likeWrites.current = likeWrites.current
      .then(async () => {
        const result = await api.resource.incrementResourceLikeCount(resource.id);
        if (!result.code && result.data != null) onLikeCount(result.data);
      })
      .catch(() => {}); // The SDK reports request failures.
  };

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

  if (hideRating && hideLikes && hideSeen) return null;
  return (
    <div className="resource-cover-engagement">
      {!hideRating && (
        <Popover
          visible={ratingOpen}
          onVisibleChange={setRatingOpen}
          placement="bottom-start"
          trigger={
            <Button
              aria-label={ratingLabel}
              title={ratingLabel}
              isDisabled={disabled || savingRating}
              className="resource-cover-engagement__button"
              size="sm"
            >
              <LuStar aria-hidden className="text-warning" />
              {rating ?? "–"}
            </Button>
          }
        >
          <div aria-label={ratingLabel} className="px-1 py-2" role="radiogroup">
            <Rating allowHalf value={rating ?? 0} onChange={saveRating} />
          </div>
        </Popover>
      )}
      {!hideLikes && (
        <Button
          aria-label={likeLabel}
          title={likeLabel}
          className="resource-cover-engagement__button"
          isDisabled={disabled}
          size="sm"
          onPress={addLike}
        >
          <LuThumbsUp aria-hidden className={likeCount ? "text-pink-300" : undefined} />
          {likeCount}
        </Button>
      )}
      {!hideSeen && (
        <span
          aria-label={seenLabel}
          className="resource-cover-engagement__seen"
          role="img"
          title={seenLabel}
        >
          {resource.seenInList ? <LuEye aria-hidden /> : <LuEyeOff aria-hidden />}
        </span>
      )}
    </div>
  );
}
