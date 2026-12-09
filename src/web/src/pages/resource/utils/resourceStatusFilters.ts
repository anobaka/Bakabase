import type { SearchFilter, SearchFilterGroup } from "@/components/ResourceFilter/models";

import { appendItems } from "@/components/ResourceFilter/utils/filterTree";
import { GroupCombinator } from "@/components/ResourceFilter/models";
import {
  deserializeStandardValue,
  serializeStandardValue,
} from "@/components/StandardValue/helpers";
import {
  InternalProperty,
  PropertyPool,
  SearchOperation,
  StandardValueType,
} from "@/sdk/constants";

export const resourceStatusOptions = [
  { propertyId: InternalProperty.FilesMissing, value: true, label: "resource.review.shortcut" },
  { propertyId: InternalProperty.HasResourceMark, value: false, label: "resource.search.unmarked" },
  { propertyId: InternalProperty.IsLiked, value: true, label: "resource.search.liked" },
  { propertyId: InternalProperty.IsLiked, value: false, label: "resource.search.unliked" },
  { propertyId: InternalProperty.SeenInList, value: false, label: "resource.search.unseen" },
] as const;

type StatusOption = (typeof resourceStatusOptions)[number];

export function matchesStatus(filter: SearchFilter, option: StatusOption) {
  return (
    !filter.disabled &&
    !filter.owner &&
    filter.propertyPool === PropertyPool.Internal &&
    filter.propertyId === option.propertyId &&
    filter.operation === SearchOperation.Equals &&
    deserializeStandardValue(filter.dbValue ?? null, StandardValueType.Boolean) === option.value
  );
}

/** A shortcut edits one ordinary root condition. Nested groups keep their own meaning. */
export function setRootStatus(
  group: SearchFilterGroup | undefined,
  option: StatusOption,
  enabled: boolean,
): SearchFilterGroup {
  const root = group ?? { combinator: GroupCombinator.And, disabled: false };
  const filters = root.filters ?? [];
  if (!enabled)
    return { ...root, filters: filters.filter((filter) => !matchesStatus(filter, option)) };
  if (filters.some((filter) => matchesStatus(filter, option))) return root;
  const value = serializeStandardValue(option.value, StandardValueType.Boolean);
  const opposite = resourceStatusOptions.find(
    (other) => other.propertyId === option.propertyId && other.value !== option.value,
  );
  if (opposite && filters.some((filter) => matchesStatus(filter, opposite))) {
    return {
      ...root,
      filters: filters.map((filter) =>
        matchesStatus(filter, opposite) ? { ...filter, dbValue: value, bizValue: value } : filter,
      ),
    };
  }
  return appendItems(root, [
    {
      kind: "filter",
      node: {
        propertyPool: PropertyPool.Internal,
        propertyId: option.propertyId,
        operation: SearchOperation.Equals,
        dbValue: value,
        bizValue: value,
        disabled: false,
      },
    },
  ]);
}

export function includesMissingFiles(group?: SearchFilterGroup): boolean {
  return (
    !!group &&
    !group.disabled &&
    (!!group.filters?.some((filter) =>
      matchesStatus({ ...filter, owner: undefined }, resourceStatusOptions[0]),
    ) ||
      !!group.groups?.some(includesMissingFiles))
  );
}
