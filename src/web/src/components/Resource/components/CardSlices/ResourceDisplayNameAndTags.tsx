import type { Property } from "@/core/models/Resource";
import type { TagValue } from "@/components/StandardValue/models";
import type { ResourceSliceProps } from "./types";

import React, { useMemo } from "react";

import { useCaptionExpansion } from "./useCaptionExpansion";

import { createScopePreferenceLookup, resolveScopedValue } from "@/core/models/Resource";
import { Link } from "@/components/bakaui";
import { PropertyPool, StandardValueType } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";
import { useResourceEntityShallowSlice } from "@/stores/resourceEntities";
import { useValueScopePriority } from "@/components/Property/ScopePriority/useScopePriority";

type Props = ResourceSliceProps & {
  highContrastBackground?: boolean;
  onTagClick?: (propertyId: number, value: TagValue) => any;
};

/**
 * Display name & primary tag row slice. Subscribes only to `displayName`, custom properties,
 * and `scopePreferences` so likes, seenInList, selection, and move state never re-render it.
 */
const ResourceDisplayNameAndTags = React.memo(function ResourceDisplayNameAndTags({
  resourceKey,
  fallbackResource,
  highContrastBackground = false,
  onTagClick,
}: Props) {
  const hideCaptionTags = useUiOptionsStore((s) => !!s.data?.resource?.hideCaptionTags);
  const { forProperty: priorityFor, hiddenScopes } = useValueScopePriority();

  const slice = useResourceEntityShallowSlice(resourceKey, fallbackResource, (r) => ({
    displayName: r?.displayName,
    customProperties: hideCaptionTags ? undefined : r?.properties?.[PropertyPool.Custom],
    scopePreferences: hideCaptionTags ? undefined : r?.scopePreferences,
  }));

  const { firstTagsValue, firstTagsValuePropertyId } = useMemo(() => {
    if (hideCaptionTags) {
      return { firstTagsValue: undefined, firstTagsValuePropertyId: undefined };
    }

    const customPropertyValues = slice.customProperties || {};
    const preferenceFor = createScopePreferenceLookup(slice.scopePreferences);

    let tagsResult: TagValue[] | undefined;
    let propIdResult: number | undefined;

    Object.keys(customPropertyValues).find((idStr) => {
      const id = parseInt(idStr, 10);
      const p: Property = customPropertyValues[id];

      if (p.bizValueType == StandardValueType.ListTag) {
        const selectedValue = resolveScopedValue(
          p.values,
          priorityFor(PropertyPool.Custom, id),
          preferenceFor(PropertyPool.Custom, id),
          p.profileScopePriority,
          hiddenScopes,
        );
        const tags = (selectedValue?.aliasAppliedBizValue ?? selectedValue?.bizValue) as
          | TagValue[]
          | undefined;

        if (tags && tags.length > 0) {
          tagsResult = tags.map((tag) => ({
            value: tag,
            ...tag,
          }));
          propIdResult = id;

          return true;
        }
      }

      return false;
    });

    return { firstTagsValue: tagsResult, firstTagsValuePropertyId: propIdResult };
  }, [hideCaptionTags, slice.customProperties, slice.scopePreferences, priorityFor, hiddenScopes]);

  const { anchorProps, panelRef, fieldProps } = useCaptionExpansion(highContrastBackground);
  const rowClass = highContrastBackground
    ? "bg-default/70 backdrop-blur-sm text-default-700 px-1.5 py-0.5 rounded-md text-xs"
    : "text-[clamp(11px,5cqw,22px)]";
  const tagsRowClass = highContrastBackground
    ? "bg-default/70 backdrop-blur-sm text-default-700 px-1.5 py-0.5 rounded-md text-xs mt-1"
    : "mt-0.5";

  return (
    <div {...anchorProps} className="resource-caption">
      <div
        ref={panelRef}
        className={`resource-caption-panel rounded text-right ${highContrastBackground ? "" : "[container-type:inline-size]"}`}
      >
        <div className={`${rowClass} ${highContrastBackground ? "" : "mt-1"}`}>
          <div className="select-text resource-limited-content" {...fieldProps("name")}>
            {slice.displayName}
          </div>
        </div>
        {firstTagsValue && firstTagsValue.length > 0 && (
          <div className={tagsRowClass}>
            <div
              className="select-text resource-limited-content resource-caption-tags opacity-70"
              {...fieldProps("tags")}
            >
              {firstTagsValue.map((v, index) => (
                <React.Fragment key={`${v.group}:${v.name}`}>
                  {index > 0 && " "}
                  <Link
                    className="resource-caption-tag text-xs cursor-pointer"
                    color="foreground"
                    size="sm"
                    underline="none"
                    onPress={() => onTagClick?.(firstTagsValuePropertyId!, v)}
                  >
                    #{v.group == undefined ? "" : `${v.group}:`}
                    {v.name}
                  </Link>
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

ResourceDisplayNameAndTags.displayName = "ResourceDisplayNameAndTags";

export default ResourceDisplayNameAndTags;
