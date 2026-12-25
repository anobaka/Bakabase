import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import "@/i18n";
import PreferenceBadge from "@/components/PreferenceBadge";
import { buildRecentResourceSearch } from "@/pages/dashboard/components/recentResourcesData";
import {
  PreferenceTier,
  ResourceProperty,
  ResourceSearchSortableProperty,
  SearchOperation,
} from "@/sdk/constants";

describe("PreferenceBadge dual-mode presentation", () => {
  it("renders non-anxious tier label without percentage in default browsing mode", () => {
    render(
      <PreferenceBadge
        mode="tier"
        score={94.2}
        tier={PreferenceTier.StronglyRecommended}
      />,
    );

    const text = document.body.textContent ?? "";
    expect(text).not.toContain("94%");
    expect(text.length).toBeGreaterThan(0);
  });

  it("hides low-tier badge by default on browsing cards to keep covers clean", () => {
    const { container } = render(
      <PreferenceBadge mode="tier" score={14} tier={PreferenceTier.Low} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders exact percentage alongside tier in precise triage/comparison mode", () => {
    render(
      <PreferenceBadge
        mode="precise"
        score={91.6}
        showLow
        tier={PreferenceTier.StronglyRecommended}
      />,
    );

    expect(screen.getByText(/92%/)).toBeTruthy();
  });

  it("builds dashboard Recommended for You query targeting unplayed high-tier resources", () => {
    const query = buildRecentResourceSearch("recommended", 12);
    expect(query.orders?.[0]?.property).toBe(ResourceSearchSortableProperty.PreferenceScore);
    expect(query.orders?.[0]?.asc).toBe(false);
    expect(query.group?.filters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          propertyId: ResourceProperty.PlayedAt,
          operation: SearchOperation.IsNull,
        }),
        expect.objectContaining({
          propertyId: ResourceProperty.PreferenceTier,
          operation: SearchOperation.In,
        }),
      ]),
    );
  });
});
