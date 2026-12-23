import type { SearchFilter, SearchFilterGroup } from "@/components/ResourceFilter/models";
import type { SearchForm } from "@/pages/resource/models";

import { describe, expect, it } from "vitest";

import { buildAutoTabName } from "../buildAutoTabName";
import {
  effectiveFiltersOf,
  filterIsEffective,
  groupHasContent,
  hasActiveSearchCriteria,
  hasSearchSummary,
} from "../searchSummary";

import { GroupCombinator } from "@/components/ResourceFilter/models";
import { PropertyPool, PropertyType, ResourceTag, SearchOperation } from "@/sdk/constants";

const filter = (bizValue?: string, disabled = false): SearchFilter => ({
  propertyId: 1,
  propertyPool: PropertyPool.Custom,
  operation: SearchOperation.Contains,
  bizValue,
  dbValue: bizValue,
  disabled,
  property: {
    id: 1,
    pool: PropertyPool.Custom,
    name: "Name",
    type: PropertyType.SingleLineText,
  } as SearchFilter["property"],
});

/** A filter the user picked a property for but never gave a value to. */
const valuelessFilter = (operation: SearchOperation = SearchOperation.Contains): SearchFilter => ({
  ...filter(),
  operation,
});

const group = (partial: Partial<SearchFilterGroup> = {}): SearchFilterGroup => ({
  combinator: GroupCombinator.And,
  disabled: false,
  ...partial,
});

const form = (partial: Partial<SearchForm> = {}): SearchForm => ({
  page: 1,
  pageSize: 50,
  ...partial,
});

describe("filterIsEffective", () => {
  it("is true for a filter carrying a value", () => {
    expect(filterIsEffective(filter("a"))).toBe(true);
  });

  it("is false for a filter the user never gave a value to", () => {
    expect(filterIsEffective(valuelessFilter())).toBe(false);
    expect(filterIsEffective(valuelessFilter(SearchOperation.In))).toBe(false);
    expect(filterIsEffective({ ...filter(), bizValue: "", dbValue: "" })).toBe(false);
  });

  it("is true for the operations that carry no value by design", () => {
    expect(filterIsEffective(valuelessFilter(SearchOperation.IsNull))).toBe(true);
    expect(filterIsEffective(valuelessFilter(SearchOperation.IsNotNull))).toBe(true);
  });

  it("is false without a property or an operation", () => {
    expect(filterIsEffective({ ...filter("a"), propertyId: undefined })).toBe(false);
    expect(filterIsEffective({ ...filter("a"), propertyPool: undefined })).toBe(false);
    expect(filterIsEffective({ ...filter("a"), operation: undefined })).toBe(false);
  });
});

describe("effectiveFiltersOf", () => {
  it("keeps only the filters that narrow the search, in order", () => {
    const a = filter("a");
    const b = filter("b");

    expect(effectiveFiltersOf(group({ filters: [a, valuelessFilter(), b] }))).toEqual([a, b]);
  });
});

describe("groupHasContent", () => {
  it("is false for an empty group", () => {
    expect(groupHasContent(group())).toBe(false);
    expect(groupHasContent(group({ filters: [], groups: [] }))).toBe(false);
  });

  it("is false for a group holding only valueless filters", () => {
    expect(groupHasContent(group({ filters: [valuelessFilter()] }))).toBe(false);
    expect(groupHasContent(group({ groups: [group({ filters: [valuelessFilter()] })] }))).toBe(
      false,
    );
  });

  it("is true for a group holding a filter", () => {
    expect(groupHasContent(group({ filters: [filter("a")] }))).toBe(true);
  });

  it("looks into nested groups", () => {
    expect(groupHasContent(group({ groups: [group({ filters: [filter("a")] })] }))).toBe(true);
    expect(groupHasContent(group({ groups: [group(), group()] }))).toBe(false);
  });

  it("counts a disabled filter — it still describes the tab", () => {
    expect(groupHasContent(group({ filters: [filter("a", true)] }))).toBe(true);
  });
});

describe("hasSearchSummary", () => {
  it("is false without a form or with a bare one", () => {
    expect(hasSearchSummary(undefined)).toBe(false);
    expect(hasSearchSummary(form())).toBe(false);
    expect(hasSearchSummary(form({ group: group() }))).toBe(false);
  });

  it("is true for any single criterion", () => {
    expect(hasSearchSummary(form({ keyword: "one piece" }))).toBe(true);
    expect(hasSearchSummary(form({ tags: [ResourceTag.Pinned] }))).toBe(true);
    expect(
      hasSearchSummary(form({ orders: [{ property: 1, asc: true }] as SearchForm["orders"] })),
    ).toBe(true);
    expect(hasSearchSummary(form({ group: group({ filters: [filter("a")] }) }))).toBe(true);
  });

  it("ignores empty collections", () => {
    expect(hasSearchSummary(form({ keyword: "", tags: [], orders: [] }))).toBe(false);
  });

  it("is false when the only filter has no value", () => {
    expect(hasSearchSummary(form({ group: group({ filters: [valuelessFilter()] }) }))).toBe(false);
  });
});

describe("hasActiveSearchCriteria", () => {
  it("is false for default empty placeholder filters (e.g. unset Source / MediaLibrary)", () => {
    expect(hasActiveSearchCriteria(undefined)).toBe(false);
    expect(hasActiveSearchCriteria(form())).toBe(false);
    expect(
      hasActiveSearchCriteria(
        form({
          group: group({
            filters: [valuelessFilter(SearchOperation.In), valuelessFilter(SearchOperation.In)],
          }),
        }),
      ),
    ).toBe(false);
  });

  it("ignores disabled effective filters and disabled groups", () => {
    expect(
      hasActiveSearchCriteria(form({ group: group({ filters: [filter("a", true)] }) })),
    ).toBe(false);
    expect(
      hasActiveSearchCriteria(
        form({ group: group({ disabled: true, filters: [filter("a")] }) }),
      ),
    ).toBe(false);
  });

  it("is true when keyword, tags, owner, deviceIds, or an enabled effective filter is set", () => {
    expect(hasActiveSearchCriteria(form({ keyword: "anime" }))).toBe(true);
    expect(hasActiveSearchCriteria(form({ tags: [ResourceTag.Pinned] }))).toBe(true);
    expect(hasActiveSearchCriteria(form({ deviceIds: [] }))).toBe(true);
    expect(hasActiveSearchCriteria(form({ deviceIds: ["dev-1"] }))).toBe(true);
    expect(
      hasActiveSearchCriteria(form({ group: group({ filters: [filter("anime")] }) })),
    ).toBe(true);
    expect(
      hasActiveSearchCriteria(
        form({ group: group({ filters: [valuelessFilter(SearchOperation.IsNull)] }) }),
      ),
    ).toBe(true);
  });
});

describe("buildAutoTabName", () => {
  it("is empty without a group", () => {
    expect(buildAutoTabName(undefined)).toBe("");
    expect(buildAutoTabName(form())).toBe("");
  });

  it("joins the values of enabled filters", () => {
    expect(buildAutoTabName(form({ group: group({ filters: [filter("a"), filter("b")] }) }))).toBe(
      "a, b",
    );
  });

  it("skips disabled filters and disabled groups", () => {
    expect(
      buildAutoTabName(form({ group: group({ filters: [filter("a"), filter("b", true)] }) })),
    ).toBe("a");
    expect(
      buildAutoTabName(form({ group: group({ disabled: true, filters: [filter("a")] }) })),
    ).toBe("");
  });

  it("descends into nested groups", () => {
    expect(
      buildAutoTabName(
        form({
          group: group({
            filters: [filter("a")],
            groups: [group({ filters: [filter("b")] })],
          }),
        }),
      ),
    ).toBe("a, b");
  });
});
