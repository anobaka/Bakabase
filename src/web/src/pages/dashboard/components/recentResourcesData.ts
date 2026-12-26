import type { BakabaseServiceModelsInputResourceSearchInputModel as ResourceSearch } from "@/sdk/Api";

import { serializeStandardValue } from "@/components/StandardValue/helpers";
import {
  PreferenceTier,
  PropertyPool,
  ResourceProperty,
  ResourceSearchSortableProperty,
  ResourceTag,
  SearchCombinator,
  SearchOperation,
  StandardValueType,
} from "@/sdk/constants";

export type RecentResourceTab = "added" | "played" | "pinned" | "recommended";
export const RECENT_RESOURCE_LIMIT = 12;

/** The same criteria drive the dashboard preview and the full resource search. */
export function buildRecentResourceSearch(
  tab: RecentResourceTab,
  pageSize = RECENT_RESOURCE_LIMIT,
) {
  return {
    page: 1,
    pageSize,
    orders: [
      {
        property:
          tab === "played"
            ? ResourceSearchSortableProperty.PlayedAt
            : tab === "recommended"
              ? ResourceSearchSortableProperty.PreferenceScore
              : ResourceSearchSortableProperty.AddDt,
        asc: false,
      },
    ],
    ...(tab === "played"
      ? {
          group: {
            combinator: SearchCombinator.And,
            disabled: false,
            filters: [
              {
                propertyPool: PropertyPool.Internal,
                propertyId: ResourceProperty.PlayedAt,
                operation: SearchOperation.IsNotNull,
                disabled: false,
              },
            ],
          },
        }
      : {}),
    ...(tab === "recommended"
      ? {
          group: {
            combinator: SearchCombinator.And,
            disabled: false,
            filters: [
              {
                propertyPool: PropertyPool.Internal,
                propertyId: ResourceProperty.PlayedAt,
                operation: SearchOperation.IsNull,
                disabled: false,
              },
              {
                propertyPool: PropertyPool.Internal,
                propertyId: ResourceProperty.PreferenceTier,
                operation: SearchOperation.In,
                dbValue: serializeStandardValue(
                  [
                    String(PreferenceTier.StronglyRecommended),
                    String(PreferenceTier.Recommended),
                  ],
                  StandardValueType.ListString,
                ),
                disabled: false,
              },
            ],
          },
        }
      : {}),
    ...(tab === "pinned" ? { tags: [ResourceTag.Pinned] } : {}),
  } satisfies ResourceSearch;
}
