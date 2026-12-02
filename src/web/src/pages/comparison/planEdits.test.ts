import { describe, expect, it } from "vitest";
import type { BakabaseServiceModelsViewComparisonPlanViewModel as Plan } from "@/sdk/Api";
import { afterSave, dirtyFields, planPatch, validWeights } from "./planEdits";

const plan: Plan = {
  id: 3,
  name: "Photos",
  threshold: 80,
  rules: [],
  createdAt: "2026-12-01",
  preferenceWeights: [{ dimension: 1, weight: 10 }],
};

describe("comparison plan drafts", () => {
  it("does not submit default search fields or zero-weight dimensions after undo", () => {
    expect(
      dirtyFields(plan, {
        search: { keyword: "", tags: [], page: 1, pageSize: 100 },
        preferenceWeights: [
          { dimension: 2, weight: 0 },
          { dimension: 1, weight: 10 },
        ],
      }),
    ).toEqual({});
    expect(dirtyFields(plan, { name: plan.name, threshold: 80 })).toEqual({});
  });
  it("saves only changed fields and keeps source scope when clearing the last filter", () => {
    const search = { page: 1, pageSize: 50, keyword: "sea", deviceIds: ["disk"] };
    const patch = planPatch(
      { ...plan, search },
      { search: { ...search, keyword: "" }, threshold: 90 },
    );
    expect(patch).toEqual({
      search: expect.objectContaining({ deviceIds: ["disk"], keyword: undefined }),
      threshold: 90,
    });
    expect(patch.rules).toBeUndefined();
  });
  it("retains newer changes including reverting a value while the request is in flight", () => {
    const submitted = { name: "Albums", threshold: 95 };
    expect(afterSave({ name: "Photos", threshold: 95 }, submitted)).toEqual({ name: "Photos" });
    expect(afterSave(submitted, submitted)).toEqual({});
  });
  it("does not save an invalid score draft", () => {
    for (const weight of [0, NaN, 101, 0.5])
      expect(validWeights([{ dimension: 2, weight }])).toBe(false);
    expect(validWeights([{ dimension: 2, weight: 100 }])).toBe(true);
  });
});
