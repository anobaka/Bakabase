import type { Property, PropertyValueScopePreference } from "@/core/models/Resource";
import type { TagValue } from "@/components/StandardValue/models";
import type { ResourceSliceProps } from "./types";

import React, { useMemo } from "react";

import { resolveScopedValue } from "@/core/models/Resource";
import { Link } from "@/components/bakaui";
import { useResourceOwner } from "@/features/management/resourceContext";
import { useOwnerResourceDisplayOptions } from "@/features/management/useOwnerResourceDisplayOptions";
import { PropertyPool, StandardValueType } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";
import { useResourceEntityShallowSlice } from "@/stores/resourceEntities";
import { useValueScopePriority } from "./useScopePriority";

type Props = ResourceSliceProps & {
  highContrastBackground?: boolean;
  onTagClick?: (propertyId: number, value: TagValue) => any;
};

const EmptyDisplayProperties: { pool: PropertyPool; id: number }[] = [];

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
  const owner = useResourceOwner();
  const isRemoteOwner = !!owner && !owner.isLocal;
  const ownerDisplayOptions = useOwnerResourceDisplayOptions();
  const displayProperties = useUiOptionsStore((s) => s.data?.resource?.displayProperties);
  const valueScopePriority = useValueScopePriority();

  const displayPropertyKeys = isRemoteOwner
    ? (ownerDisplayOptions.data?.uiResource?.displayProperties ?? EmptyDisplayProperties)
    : (displayProperties ?? EmptyDisplayProperties);

  const slice = useResourceEntityShallowSlice(resourceKey, fallbackResource, (r) => ({
    displayName: r?.displayName,
    customProperties: r?.properties?.[PropertyPool.Custom],
    scopePreferences: r?.scopePreferences,
  }));

  const { firstTagsValue, firstTagsValuePropertyId } = useMemo(() => {
    const customPropertyValues = slice.customProperties || {};
    const scopePrefMap = new Map<string, PropertyValueScopePreference>();

    for (const p of slice.scopePreferences ?? []) {
      scopePrefMap.set(`${p.propertyPool}-${p.propertyId}`, p);
    }

    let tagsResult: TagValue[] | undefined;
    let propIdResult: number | undefined;

    Object.keys(customPropertyValues).find((idStr) => {
      const id = parseInt(idStr, 10);
      const p: Property = customPropertyValues[id];

      if (p.bizValueType == StandardValueType.ListTag) {
        const selectedValue = resolveScopedValue(
          p.values,
          valueScopePriority,
          scopePrefMap.get(`${PropertyPool.Custom}-${id}`),
          p.profileScopePriority,
        );
        const tags = (selectedValue?.aliasAppliedBizValue ?? selectedValue?.bizValue) as
          | TagValue[]
          | undefined;

        if (
          tags &&
          tags.length > 0 &&
          displayPropertyKeys.some((dpk) => dpk.pool == PropertyPool.Custom && dpk.id == id)
        ) {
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
  }, [slice.customProperties, slice.scopePreferences, valueScopePriority, displayPropertyKeys]);

  // inline 模式下 (highContrastBackground=true) 父元素是 w-fit，不能用 container queries
  // 非 inline 模式下可以用 container queries 实现字体随容器缩放
  return (
    <div
      className={`rounded text-right ${highContrastBackground ? "" : "[container-type:inline-size]"}`}
    >
      <div
        className={`${highContrastBackground ? "bg-default/70 backdrop-blur-sm text-default-700 px-1.5 py-0.5 rounded-md text-xs" : "mt-1 text-[clamp(11px,5cqw,22px)]"}`}
      >
        <div className="select-text resource-limited-content">{slice.displayName}</div>
      </div>
      {firstTagsValue && firstTagsValue.length > 0 && (
        <div
          className={`${highContrastBackground ? "bg-default/70 backdrop-blur-sm text-default-700 px-1.5 py-0.5 rounded-md mt-1 text-xs" : "mt-1 text-[clamp(11px,5cqw,22px)]"}`}
        >
          <div className="select-text resource-limited-content flex flex-wrap opacity-70 leading-3 gap-px">
            {firstTagsValue.map((v) => (
              <Link
                key={`${v.group}:${v.name}`}
                className={"text-xs cursor-pointer"}
                color={"foreground"}
                size={"sm"}
                underline={"none"}
                onPress={() => {
                  onTagClick?.(firstTagsValuePropertyId!, v);
                }}
              >
                #{v.group == undefined ? "" : `${v.group}:`}
                {v.name}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});

ResourceDisplayNameAndTags.displayName = "ResourceDisplayNameAndTags";

export default ResourceDisplayNameAndTags;
