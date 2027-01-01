import type { CSSProperties } from "react";
import type { PropertyType } from "@/sdk/constants";
import type { ResourceSliceProps } from "./types";

import React, { useMemo } from "react";
import moment from "moment";

import StandardValueRenderer from "@/components/StandardValue/ValueRenderer";
import { convertFromApiValue } from "@/components/StandardValue/helpers";
import { createScopePreferenceLookup, resolveScopedValue } from "@/core/models/Resource";
import { isReferenceValueType } from "@/components/Property/PropertySystem";
import CoverPropertyValue from "@/components/Resource/components/CoverPropertyValue";
import { Chip } from "@/components/bakaui";
import { autoBackgroundColor } from "@/components/utils";
import { useResourceOwner } from "@/features/management/resourceContext";
import { useOwnerResourceDisplayOptions } from "@/features/management/useOwnerResourceDisplayOptions";
import { useResourceCoverProperties } from "@/features/management/useResourceCoverProperties";
import { PropertyPool, ResourceProperty, StandardValueType } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";
import { useResourceEntityShallowSlice } from "@/stores/resourceEntities";
import { useValueScopePriority } from "@/components/Property/ScopePriority/useScopePriority";

const EmptyDisplayProperties: { pool: PropertyPool; id: number }[] = [];

/**
 * Bottom-left display property chips slice.
 * Only subscribes to `likeCount` / `seenInList` when the user explicitly adds them to
 * cover `displayProperties`, so routine likes and list impressions do not re-render this slice.
 */
const ResourceDisplayProperties = React.memo(function ResourceDisplayProperties({
  resourceKey,
  fallbackResource,
}: ResourceSliceProps) {
  const owner = useResourceOwner();
  const isRemoteOwner = !!owner && !owner.isLocal;
  const ownerDisplayOptions = useOwnerResourceDisplayOptions();
  const displayProperties = useUiOptionsStore((s) => s.data?.resource?.displayProperties);
  const { forProperty: priorityFor, hiddenScopes } = useValueScopePriority();

  const displayPropertyKeys = isRemoteOwner
    ? (ownerDisplayOptions.data?.uiResource?.displayProperties ?? EmptyDisplayProperties)
    : (displayProperties ?? EmptyDisplayProperties);

  const needsLikeCount = displayPropertyKeys.some(
    (dpk) =>
      dpk.pool === PropertyPool.Internal &&
      (dpk.id === ResourceProperty.LikeCount || dpk.id === ResourceProperty.IsLiked),
  );
  const needsSeenInList = displayPropertyKeys.some(
    (dpk) => dpk.pool === PropertyPool.Internal && dpk.id === ResourceProperty.SeenInList,
  );

  const slice = useResourceEntityShallowSlice(resourceKey, fallbackResource, (r) => ({
    id: r?.id,
    properties: r?.properties,
    scopePreferences: r?.scopePreferences,
    collections: r?.collections,
    mediaLibraries: r?.mediaLibraries,
    mediaLibraryName: r?.mediaLibraryName,
    mediaLibraryColor: r?.mediaLibraryColor,
    createdAt: r?.createdAt,
    playedAt: r?.playedAt,
    fileCreatedAt: r?.fileCreatedAt,
    fileModifiedAt: r?.fileModifiedAt,
    likeCount: needsLikeCount ? r?.likeCount : undefined,
    seenInList: needsSeenInList ? r?.seenInList : undefined,
  }));

  const preferenceFor = useMemo(
    () => createScopePreferenceLookup(slice.scopePreferences),
    [slice.scopePreferences],
  );

  const customCoverPropertyIds = useMemo(() => {
    const hasReference = displayPropertyKeys.some((key) => {
      const property = slice.properties?.[PropertyPool.Custom]?.[key.id];

      return key.pool === PropertyPool.Custom && property && isReferenceValueType(property.type);
    });

    return hasReference
      ? displayPropertyKeys
          .filter((key) => key.pool === PropertyPool.Custom)
          .map((key) => key.id)
      : [];
  }, [displayPropertyKeys, slice.properties]);

  const coverPropertyDefinitions = useResourceCoverProperties(customCoverPropertyIds).data;

  if (slice.id == null || displayPropertyKeys.length === 0) return null;

  return (
    <>
      {displayPropertyKeys.flatMap((dpk) => {
        const style: CSSProperties = {};

        let bizValue: any | undefined;
        let bizValueType: StandardValueType | undefined;
        let propertyType: PropertyType | undefined;
        let propertyDbValue: any;

        try {
          switch (dpk.pool) {
            case PropertyPool.Internal:
              switch (dpk.id) {
                case ResourceProperty.CollectionMulti:
                  // One chip per collection. Rule members are in here too — the server does
                  // not distinguish, because a member is a member.
                  if (slice.collections && slice.collections.length > 0) {
                    return slice.collections.map((c) => {
                      const cStyle: CSSProperties = {};

                      if (c.color) {
                        cStyle.color = c.color;
                        cStyle.backgroundColor = autoBackgroundColor(c.color);
                      }

                      return (
                        <Chip
                          key={`${dpk.pool}-${dpk.id}-${c.id}`}
                          className={"h-auto w-fit resource-display-property-chip"}
                          radius={"sm"}
                          size={"sm"}
                          style={cStyle}
                          variant={"flat"}
                        >
                          <StandardValueRenderer
                            type={StandardValueType.String}
                            value={c.name}
                            variant="light"
                          />
                        </Chip>
                      );
                    });
                  }

                  return [];
                case ResourceProperty.MediaLibraryV2:
                case ResourceProperty.MediaLibraryV2Multi:
                  // Render multiple chips for multiple media libraries
                  if (slice.mediaLibraries && slice.mediaLibraries.length > 0) {
                    return slice.mediaLibraries.map((ml) => {
                      const mlStyle: CSSProperties = {};

                      if (ml.color) {
                        mlStyle.color = ml.color;
                        mlStyle.backgroundColor = autoBackgroundColor(ml.color);
                      }

                      return (
                        <Chip
                          key={`${dpk.pool}-${dpk.id}-${ml.id}`}
                          className={"h-auto w-fit resource-display-property-chip"}
                          radius={"sm"}
                          size={"sm"}
                          style={mlStyle}
                          variant={"flat"}
                        >
                          <StandardValueRenderer
                            type={StandardValueType.String}
                            value={ml.name}
                            variant="light"
                          />
                        </Chip>
                      );
                    });
                  }
                  // Fallback to legacy single value
                  if (slice.mediaLibraryColor) {
                    style.color = slice.mediaLibraryColor;
                    style.backgroundColor = autoBackgroundColor(slice.mediaLibraryColor);
                  }
                  bizValue = slice.mediaLibraryName;
                  bizValueType = StandardValueType.String;
                  break;
                case ResourceProperty.CreatedAt:
                  bizValue = moment(slice.createdAt).format("YYYY-MM-DD");
                  bizValueType = StandardValueType.String;
                  break;
                case ResourceProperty.LikeCount:
                  bizValue = slice.likeCount ?? 0;
                  bizValueType = StandardValueType.Decimal;
                  break;
                case ResourceProperty.IsLiked:
                  bizValue = (slice.likeCount ?? 0) > 0;
                  bizValueType = StandardValueType.Boolean;
                  break;
                case ResourceProperty.SeenInList:
                  bizValue = !!slice.seenInList;
                  bizValueType = StandardValueType.Boolean;
                  break;
                case ResourceProperty.PlayedAt:
                  if (slice.playedAt) {
                    bizValue = slice.playedAt;
                    bizValueType = StandardValueType.String;
                  }
                  break;
                case ResourceProperty.FileCreatedAt:
                  bizValue = moment(slice.fileCreatedAt).format("YYYY-MM-DD");
                  bizValueType = StandardValueType.String;
                  break;
                case ResourceProperty.FileModifiedAt:
                  bizValue = moment(slice.fileModifiedAt).format("YYYY-MM-DD");
                  bizValueType = StandardValueType.String;
                  break;
              }
              break;
            case PropertyPool.Reserved:
            case PropertyPool.Custom: {
              const property = slice.properties?.[dpk.pool as PropertyPool]?.[dpk.id];
              const selectedValue = resolveScopedValue(
                property?.values,
                priorityFor(dpk.pool, dpk.id),
                preferenceFor(dpk.pool, dpk.id),
                property?.profileScopePriority,
                hiddenScopes,
              );
              const rawBizValue =
                selectedValue?.aliasAppliedBizValue ?? selectedValue?.bizValue;

              propertyDbValue = selectedValue?.value;
              bizValueType = property?.bizValueType;
              propertyType = property?.type;
              bizValue =
                bizValueType != undefined
                  ? convertFromApiValue(rawBizValue, bizValueType)
                  : rawBizValue;
              break;
            }
          }
        } catch (error) {
          console.warn(`[Resource:${slice.id}] error rendering display property`, error);
        }

        if (bizValue == undefined || bizValueType == undefined) {
          return [];
        }

        return [
          <Chip
            key={`${dpk.pool}-${dpk.id}`}
            className={"h-auto w-fit resource-display-property-chip"}
            classNames={
              bizValueType === StandardValueType.ListTag
                ? { content: "min-w-0 truncate" }
                : undefined
            }
            radius={"sm"}
            size={"sm"}
            style={style}
            variant={"flat"}
          >
            <CoverPropertyValue
              dbValue={propertyDbValue}
              definition={
                dpk.pool === PropertyPool.Custom
                  ? coverPropertyDefinitions?.get(dpk.id)
                  : undefined
              }
              propertyType={propertyType}
              type={bizValueType}
              value={bizValue}
            />
          </Chip>,
        ];
      })}
    </>
  );
});

ResourceDisplayProperties.displayName = "ResourceDisplayProperties";

export default ResourceDisplayProperties;
