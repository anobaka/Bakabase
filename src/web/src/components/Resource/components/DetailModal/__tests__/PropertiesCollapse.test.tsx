import type * as ReactI18next from "react-i18next";
import type { Resource } from "@/core/models/Resource";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import Properties from "../Properties";

import { PropertyPool, PropertyType, PropertyValueScope, StandardValueType } from "@/sdk/constants";

const mockApi = vi.hoisted(() => ({
  property: {
    getPropertiesByPool: vi.fn().mockResolvedValue({ data: [] }),
  },
  customProperty: {
    getCustomPropertyByKeys: vi.fn().mockResolvedValue({
      data: [
        {
          id: 1,
          pool: 4,
          name: "Status",
          type: 3,
          dbValueType: 1,
          bizValueType: 1,
          order: 0,
        },
        {
          id: 2,
          pool: 4,
          name: "Tags",
          type: 16,
          dbValueType: 2,
          bizValueType: 9,
          order: 1,
        },
        {
          id: 3,
          pool: 4,
          name: "Actor",
          type: 1,
          dbValueType: 1,
          bizValueType: 1,
          order: 2,
        },
      ],
    }),
  },
  resource: {
    putResourcePropertyValue: vi.fn().mockResolvedValue({ code: 0 }),
  },
}));

vi.mock("@/features/management/resourceContext", () => ({
  useResourceApi: () => mockApi,
  useResourceOwner: () => undefined,
}));

vi.mock("@/features/management/useOwnerResourceDisplayOptions", () => ({
  useOwnerResourceDisplayOptions: () => ({ data: undefined }),
}));

const resourceOptionsState = { data: { propertyValueScopePriority: [PropertyValueScope.Manual] } };
const uiOptionsState = { data: {}, patch: vi.fn() };

vi.mock("@/stores/options", () => ({
  useResourceOptionsStore: (selector?: (s: any) => any) =>
    selector ? selector(resourceOptionsState) : resourceOptionsState,
  useUiOptionsStore: () => uiOptionsState,
}));

vi.mock("@/components/Property/components/PropertyValueRenderer", () => ({
  default: ({ bizValue }: { bizValue?: string }) => (
    <span data-testid="prop-val">{bizValue ?? "empty-editor"}</span>
  ),
}));

vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: vi.fn() }),
}));

vi.mock("@/components/Property/ScopePriority", () => ({
  default: () => null,
}));

vi.mock("@/components/Chips/Property/BriefProperty", () => ({
  default: ({ property }: { property: { name: string } }) => (
    <span data-testid="prop-label">{property.name}</span>
  ),
}));

vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof ReactI18next>()),
  useTranslation: () => ({
    t: (key: string, opts?: { count?: number }) =>
      opts?.count !== undefined ? `${key}:${opts.count}` : key,
  }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const sampleResource = {
  id: 101,
  properties: {
    [PropertyPool.Custom]: {
      1: {
        name: "Status",
        type: PropertyType.SingleChoice,
        dbValueType: StandardValueType.String,
        bizValueType: StandardValueType.String,
        visible: true,
        order: 0,
        values: [
          {
            scope: PropertyValueScope.Manual,
            value: "TBD",
            bizValue: "TBD",
            aliasAppliedBizValue: "TBD",
          },
        ],
      },
      2: {
        name: "Tags",
        type: PropertyType.Tags,
        dbValueType: StandardValueType.ListString,
        bizValueType: StandardValueType.ListTag,
        visible: true,
        order: 1,
        values: [],
      },
      3: {
        name: "Actor",
        type: PropertyType.SingleLineText,
        dbValueType: StandardValueType.String,
        bizValueType: StandardValueType.String,
        visible: true,
        order: 2,
        values: [],
      },
    },
  },
} as unknown as Resource;

describe("Properties collapseEmpty behavior", () => {
  it("renders filled properties as cards and collapses empty bound properties into clickable pills", async () => {
    render(
      <Properties
        card
        collapseEmpty
        columns={3}
        reload={vi.fn().mockResolvedValue(undefined)}
        resource={sampleResource}
        restrictedPropertyPool={PropertyPool.Custom}
      />,
    );

    await waitFor(() => {
      expect(screen.getAllByTestId("prop-label").map((el) => el.textContent)).toEqual(["Status"]);
    });

    // Empty properties are collapsed into summary + pills rather than full cards.
    expect(screen.getByText("resource.detail.emptyPropertiesSummary:2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tags" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actor" })).toBeInTheDocument();

    // Clicking a single empty pill pins that property open as a card.
    fireEvent.click(screen.getByRole("button", { name: "Tags" }));
    expect(screen.getAllByTestId("prop-label").map((el) => el.textContent)).toEqual([
      "Status",
      "Tags",
    ]);
    expect(screen.getByText("resource.detail.emptyPropertiesSummary:1")).toBeInTheDocument();

    // Clicking expand reveals the remaining empty property cards.
    fireEvent.click(screen.getByRole("button", { name: "resource.detail.expandEmptyProperties" }));
    expect(screen.getAllByTestId("prop-label").map((el) => el.textContent)).toEqual([
      "Status",
      "Tags",
      "Actor",
    ]);
  });
});
