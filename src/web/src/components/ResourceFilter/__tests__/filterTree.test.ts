import { describe, expect, it } from "vitest";

import { GroupCombinator, type SearchFilterGroup } from "../models";
import { childrenOf, moveItem, nodeKey } from "../utils/filterTree";
import { toFilterGroupInputModel } from "../utils/toInputModel";
import { PropertyPool, SearchOperation } from "@/sdk/constants";

const query = (): SearchFilterGroup => ({
  disabled: false,
  combinator: GroupCombinator.And,
  filters: [1, 2].map((propertyId) => ({
    disabled: false,
    propertyId,
    propertyPool: PropertyPool.Custom,
    operation: SearchOperation.Equals,
    owner: { serverId: "source", libraryEpoch: "epoch" },
    dbValue: String(propertyId),
  })),
  groups: [
    {
      disabled: true,
      combinator: GroupCombinator.Or,
      groups: [{ disabled: false, combinator: GroupCombinator.And }],
    },
  ],
});

describe("resource filter tree moves", () => {
  it("interleaves a restored group with its sibling filters and serializes the display order", () => {
    const root = query();
    const [first, second] = root.filters!;
    const [branch] = root.groups!;
    const next = moveItem(root, nodeKey(branch), nodeKey(root), nodeKey(second));
    expect(childrenOf(next).map((item) => item.kind)).toEqual(["filter", "group", "filter"]);
    expect(next.filters).toEqual([
      { ...first, position: 0 },
      { ...second, position: 2 },
    ]);
    expect(next.groups).toEqual([{ ...branch, position: 1 }]);
    expect(toFilterGroupInputModel(next).groups?.[0].position).toBe(1);
    expect(toFilterGroupInputModel(next).filters?.[1].position).toBe(2);
    expect(root).toEqual(query());
  });

  it("reparents a condition into a nested OR, preserves its owner/value and can move it out again", () => {
    const root = query();
    const [filter] = root.filters!;
    const [branch] = root.groups!;
    const next = moveItem(root, nodeKey(filter), nodeKey(branch));
    expect(next.filters?.map((f) => f.propertyId)).toEqual([2]);
    expect(next.groups![0].combinator).toBe(GroupCombinator.Or);
    expect(next.groups![0].filters).toEqual([{ ...filter, position: 1 }]);
    const undone = moveItem(next, nodeKey(filter), nodeKey(next), nodeKey(next.filters![0]));
    expect(undone.filters?.map((f) => f.propertyId)).toEqual([1, 2]);
    expect(undone.groups![0].filters).toEqual([]);
  });

  it("rejects dropping a group onto its own descendants, the root node, or a missing anchor", () => {
    const root = query(),
      branch = root.groups![0],
      descendant = branch.groups![0];
    expect(moveItem(root, nodeKey(branch), nodeKey(descendant))).toBe(root);
    expect(moveItem(root, nodeKey(branch), nodeKey(branch))).toBe(root);
    expect(moveItem(root, nodeKey(branch), nodeKey(root))).toBe(root);
    expect(
      moveItem(root, nodeKey(root.filters![0]), nodeKey(root), nodeKey(root.filters![1])),
    ).toBe(root);
    expect(moveItem(root, nodeKey(root), nodeKey(branch))).toBe(root);
    expect(moveItem(root, nodeKey(root.filters![0]), nodeKey(branch), "missing")).toBe(root);
  });
});
