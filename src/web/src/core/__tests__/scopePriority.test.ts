import type { PropertyValueScopePreference, Value } from "@/core/models/Resource";

import { describe, expect, it } from "vitest";

import {
  buildEffectiveScopePriority,
  createScopePreferenceLookup,
  globalOrderFor,
  globalScopeKey,
  resolveScopedValue,
  resourceScopeKey,
} from "@/core/models/Resource";
import { PropertyPool, PropertyValueScope } from "@/sdk/constants";

const { Manual, Synchronization, Av } = PropertyValueScope;
const globalPriority = [Manual, Synchronization, Av];
const values = (...entries: [PropertyValueScope, unknown][]): Value[] =>
  entries.map(([scope, bizValue]) => ({ scope, bizValue }));
const preference = (...entries: [PropertyValueScope, boolean][]): PropertyValueScopePreference => ({
  resourceId: 1,
  propertyPool: PropertyPool.Custom,
  propertyId: 7,
  priorities: entries.map(([scope, fallbackOnEmpty]) => ({ scope, fallbackOnEmpty })),
});

describe("resource property scope priority", () => {
  it("applies instance visibility after profile, resource and fallback rules", () => {
    const candidates = values([Av, "hidden"], [Manual, "visible"]);
    const hidden = new Set([Av]);
    const order = preference([Av, true], [Manual, true]);

    expect(resolveScopedValue(candidates, globalPriority, order, null, hidden)?.bizValue).toBe(
      "visible",
    );
    expect(resolveScopedValue(candidates, globalPriority, undefined, [Av], hidden)?.bizValue).toBe(
      "visible",
    );
    expect(
      buildEffectiveScopePriority(
        globalPriority,
        preference([Av, false], [Manual, true]),
        null,
        hidden,
      ),
    ).toEqual([]);
    expect(resolveScopedValue(candidates, globalPriority, order)?.bizValue).toBe("hidden");
  });

  it("keeps excluded scopes out of explicit global and resource orders", () => {
    const candidates = values([Manual, "Manual"], [Av, "Site"]);
    const rules = {
      [globalScopeKey]: [
        { scope: Synchronization, fallbackOnEmpty: true },
        { scope: Av, fallbackOnEmpty: true },
      ],
      [`${PropertyPool.Custom}-7`]: [{ scope: Manual, fallbackOnEmpty: true }],
    };
    const global = globalOrderFor(globalPriority, rules, PropertyPool.Reserved, 7);

    expect(global).toEqual([Synchronization, Av]);
    expect(resolveScopedValue(candidates, global)?.bizValue).toBe("Site");
    expect(globalOrderFor(globalPriority, rules, PropertyPool.Custom, 7)).toEqual([Manual]);
    const explicit = {
      ...resourceScopeKey,
      resourceId: 1,
      priorities: [{ scope: Synchronization, fallbackOnEmpty: true }],
    };

    expect(resolveScopedValue(candidates, global, explicit, [Manual])).toBeUndefined();
    rules[globalScopeKey][0].fallbackOnEmpty = false;
    expect(globalOrderFor(globalPriority, rules, PropertyPool.Reserved, 7)).toEqual([
      Synchronization,
    ]);
  });

  it("applies a global property cutoff only to the matching pool and ID, under profile and resource orders", () => {
    const rules = {
      [`${PropertyPool.Custom}-7`]: [
        { scope: Av, fallbackOnEmpty: false },
        { scope: Manual, fallbackOnEmpty: true },
      ],
    };
    const baseline = globalOrderFor(globalPriority, rules, PropertyPool.Custom, 7);

    expect(baseline).toEqual([Av]);
    expect(globalOrderFor(globalPriority, rules, PropertyPool.Reserved, 7)).toEqual(globalPriority);
    expect(globalOrderFor(globalPriority, rules, PropertyPool.Custom, 8)).toEqual(globalPriority);
    expect(buildEffectiveScopePriority(baseline, undefined, [Synchronization])).toEqual([
      Synchronization,
      Av,
    ]);
    expect(
      buildEffectiveScopePriority(
        baseline,
        { ...preference([Manual, true]), ...resourceScopeKey, appendUnlistedScopes: true },
        [Synchronization],
      ),
    ).toEqual([Manual, Synchronization, Av]);
  });

  it("uses the resource order across pools without replacing individual overrides", () => {
    const order = { ...preference([Av, true]), ...resourceScopeKey, appendUnlistedScopes: true };
    const individual = preference([Manual, false]);
    const lookup = createScopePreferenceLookup([order, individual]);
    const candidates = values([Manual, null], [Av, "Resource"]);

    expect(lookup(PropertyPool.Internal, 7)).toBeUndefined();
    expect(lookup(PropertyPool.Reserved, 7)).toBe(order);
    expect(lookup(PropertyPool.Custom, 8)).toBe(order);
    expect(
      resolveScopedValue(candidates, globalPriority, lookup(PropertyPool.Custom, 7)),
    ).toBeUndefined();
    expect(createScopePreferenceLookup([preference(), order])(PropertyPool.Custom, 7)).toBe(order);
    expect(buildEffectiveScopePriority(globalPriority, order, [Synchronization, Av])).toEqual([
      Av,
      Synchronization,
      Manual,
    ]);
    expect(
      resolveScopedValue(values([Manual, false], [Synchronization, 0]), globalPriority, order, [
        Synchronization,
      ])?.bizValue,
    ).toBe(0);
  });

  it.each([undefined, null, []])(
    "preserves global behavior without profile priority (%s)",
    (profile) => {
      expect(buildEffectiveScopePriority(globalPriority, undefined, profile)).toEqual(
        globalPriority,
      );
      expect(
        resolveScopedValue(
          values([Manual, "Manual"], [Av, "AV"]),
          globalPriority,
          undefined,
          profile,
        )?.bizValue,
      ).toBe("Manual");
    },
  );

  it("uses profile priority before global and keeps every remaining scope once", () => {
    expect(buildEffectiveScopePriority(globalPriority, undefined, [Av, Av])).toEqual([
      Av,
      Manual,
      Synchronization,
    ]);
    expect(
      resolveScopedValue(values([Manual, "Manual"], [Av, "Profile"]), globalPriority, undefined, [
        Av,
      ])?.bizValue,
    ).toBe("Profile");
  });

  it("falls through an empty profile scope in the remaining global order", () => {
    expect(
      resolveScopedValue(
        values([Av, " "], [Manual, "Manual"], [Synchronization, "Synchronized"]),
        [Synchronization, Manual, Av],
        undefined,
        [Av],
      )?.bizValue,
    ).toBe("Synchronized");
  });

  it("lets a resource override replace profile priority and restores profile on reset", () => {
    const candidates = values([Manual, "Resource"], [Av, "Profile"]);

    expect(
      resolveScopedValue(candidates, globalPriority, preference([Manual, true]), [Av])?.bizValue,
    ).toBe("Resource");
    expect(resolveScopedValue(candidates, globalPriority, preference(), [Av])?.bizValue).toBe(
      "Profile",
    );
  });

  it("keeps a resource cutoff from falling through to profile or global", () => {
    expect(
      resolveScopedValue(
        values([Manual, ""], [Av, "Profile"]),
        globalPriority,
        preference([Manual, false], [Av, true]),
        [Av],
      ),
    ).toBeUndefined();
  });

  it("continues only within the resource override's own fallback chain", () => {
    const candidates = values([Manual, null], [Synchronization, "Fallback"], [Av, "Profile"]);

    expect(
      resolveScopedValue(
        candidates,
        globalPriority,
        preference([Manual, true], [Synchronization, true]),
        [Av],
      )?.bizValue,
    ).toBe("Fallback");
    expect(
      resolveScopedValue(candidates, globalPriority, preference([Manual, true]), [Av]),
    ).toBeUndefined();
  });

  it.each([0, false])("keeps the nonempty profile value %s", (value) => {
    expect(
      resolveScopedValue(values([Manual, "Fallback"], [Av, value]), globalPriority, undefined, [Av])
        ?.bizValue,
    ).toBe(value);
  });
});
