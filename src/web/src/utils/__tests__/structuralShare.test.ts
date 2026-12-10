import { describe, expect, it } from "vitest";

import { structuralShare } from "../structuralShare";
import { useResourceOptionsStore, useUiOptionsStore } from "@/stores/options";

describe("structuralShare", () => {
  it("reuses references for unchanged nested objects and arrays", () => {
    const prev = {
      colCount: 5,
      displayProperties: [{ pool: 1, id: 2 }],
      nested: { a: 1, b: [1, 2, 3] },
    };
    const next = {
      colCount: 6,
      displayProperties: [{ pool: 1, id: 2 }],
      nested: { a: 1, b: [1, 2, 3] },
    };

    const shared = structuralShare(prev, next);

    expect(shared).not.toBe(prev);
    expect(shared.colCount).toBe(6);
    expect(shared.displayProperties).toBe(prev.displayProperties);
    expect(shared.nested).toBe(prev.nested);
    expect(shared.nested.b).toBe(prev.nested.b);
  });

  it("returns prev itself when the entire tree is deeply equal", () => {
    const prev = { a: [1, { b: "x" }], c: null };
    const next = { a: [1, { b: "x" }], c: null };

    expect(structuralShare(prev, next)).toBe(prev);
  });

  it("keeps unchanged option slices referentially stable across full SignalR OptionsChanged payloads", () => {
    useUiOptionsStore.setState(useUiOptionsStore.getInitialState());
    useResourceOptionsStore.setState(useResourceOptionsStore.getInitialState());

    useUiOptionsStore.getState().update({
      resource: {
        colCount: 5,
        displayProperties: [{ pool: 4, id: 10 }],
        hideCoverLikeButton: false,
      } as any,
    });
    const firstDisplayProps = useUiOptionsStore.getState().data.resource?.displayProperties;

    // Simulate SignalR OptionsChanged pushing a fresh JSON-deserialized UIOptions object
    // where only an unrelated field changed.
    useUiOptionsStore.getState().update({
      resource: {
        colCount: 6,
        displayProperties: [{ pool: 4, id: 10 }],
        hideCoverLikeButton: true,
      } as any,
    });
    expect(useUiOptionsStore.getState().data.resource?.displayProperties).toBe(firstDisplayProps);

    useResourceOptionsStore.getState().update({
      propertyValueScopePriority: [0, 1, 2],
      savedSearches: [{ id: "s1", name: "Tab 1" }] as any,
    });
    const firstScopePriority = useResourceOptionsStore.getState().data.propertyValueScopePriority;
    const firstSavedSearches = useResourceOptionsStore.getState().data.savedSearches;

    // Scrolling across a page boundary patches searchCriteria and pushes full ResourceOptions.
    useResourceOptionsStore.getState().update({
      propertyValueScopePriority: [0, 1, 2],
      savedSearches: [{ id: "s1", name: "Tab 1" }] as any,
      lastSearchV2: { page: 2 } as any,
    });
    expect(useResourceOptionsStore.getState().data.propertyValueScopePriority).toBe(
      firstScopePriority,
    );
    expect(useResourceOptionsStore.getState().data.savedSearches).toBe(firstSavedSearches);
  });
});
