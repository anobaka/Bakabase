import { describe, expect, it } from "vitest";

import { GroupCombinator, type SearchFilterGroup } from "@/components/ResourceFilter/models";
import { InternalProperty, PropertyPool, SearchOperation } from "@/sdk/constants";
import {
  includesMissingFiles,
  resourceStatusOptions,
  setRootStatus,
} from "../resourceStatusFilters";

describe("resource status shortcuts", () => {
  const [missing, unmarked] = resourceStatusOptions;
  it("switches like status without removing the unseen condition or editing nested groups", () => {
    const [, , liked, unliked, unseen] = resourceStatusOptions;
    const group = setRootStatus(setRootStatus(undefined, unseen, true), liked, true);
    const nested = setRootStatus(undefined, liked, true);
    const updated = setRootStatus({ ...group, groups: [nested] }, unliked, true);
    expect(updated.groups).toEqual([nested]);
    expect(updated.filters?.map((filter) => [filter.propertyId, filter.dbValue])).toEqual([
      [InternalProperty.SeenInList, "False"],
      [InternalProperty.IsLiked, "False"],
    ]);
  });
  it("keeps ordinary typed predicates in the tree and preserves a restored nested OR", () => {
    const initial: SearchFilterGroup = {
      combinator: GroupCombinator.Or,
      disabled: false,
      groups: [setRootStatus(undefined, missing, true)],
    };
    const updated = setRootStatus(initial, unmarked, true);
    expect(updated.filters).toEqual([
      expect.objectContaining({
        propertyPool: PropertyPool.Internal,
        propertyId: InternalProperty.HasResourceMark,
        operation: SearchOperation.Equals,
        dbValue: "False",
      }),
    ]);
    expect(setRootStatus(updated, unmarked, true)).toBe(updated);
    expect(setRootStatus(updated, missing, false).groups).toEqual(updated.groups);
    expect(includesMissingFiles(updated)).toBe(true);
    expect(includesMissingFiles({ ...updated, disabled: true })).toBe(false);
    expect(initial.filters).toBeUndefined();
  });
});
