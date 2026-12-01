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
