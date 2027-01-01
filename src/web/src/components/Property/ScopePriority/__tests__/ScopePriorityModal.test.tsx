import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ScopePriorityModal from "..";
import { propertyRows, scopeOrderState } from "../scopeOrder";

import { globalScopeKey, resourceScopeKey } from "@/core/models/Resource";
import { ProviderSlotKind, usePluginsStore } from "@/stores/plugins";
import {
  PropertyPool,
  PropertyType,
  PropertyValueScope,
  ReservedProperty,
  StandardValueType,
} from "@/sdk/constants";

const { put, reset, reload, patch, update, catalog } = vi.hoisted(() => ({
  patch: vi.fn().mockResolvedValue({ code: 0 }),
  update: vi.fn(),
  catalog: vi.fn().mockResolvedValue({ code: 0, data: [] }),
  put: vi.fn().mockResolvedValue({ code: 0 }),
  reset: vi.fn().mockResolvedValue({ code: 0 }),
  reload: vi.fn().mockResolvedValue(undefined),
}));

const { owner, getScopes, setEnabled, options, remoteOptions } = vi.hoisted(() => ({
  owner: vi.fn(),
  getScopes: vi.fn(),
  setEnabled: vi.fn(),
  options: vi.fn(),
  remoteOptions: vi.fn(),
}));

vi.mock("@/sdk/BApi", () => ({
  default: {
    plugins: { getInstanceValueScopes: getScopes, setInstanceValueScopeEnabled: setEnabled },
  },
}));
vi.mock("@/features/management/resourceContext", () => ({
  useResourceOwner: owner,
  useResourceApi: () => ({
    property: { getPropertiesByPool: catalog },
    options: { patchResourceOptions: patch },
    resource: {
      putResourcePropertyValueScopePreference: put,
      deleteResourcePropertyValueScopePreference: reset,
    },
  }),
}));
vi.mock("@/features/management/useOwnerResourceDisplayOptions", () => ({
  useOwnerResourceDisplayOptions: remoteOptions,
}));
vi.mock("@/stores/resourceEntities", () => ({ refreshScopeDisplays: vi.fn() }));
vi.mock("@/stores/options", () => ({
  useResourceOptionsStore: (selector: (s: unknown) => unknown) =>
    selector({ update, data: options() }),
}));
vi.mock("@/features/management/useResourceCoverProperties", () => ({
  useResourceCoverProperties: () => ({}),
}));
vi.mock("@/components/Property/components/PropertyValueRenderer", () => ({
  default: ({ bizValue }: { bizValue?: string }) => <span>{bizValue}</span>,
}));
vi.mock("@/components/StandardValue/ValueRenderer", () => ({
  default: ({ value }: { value: string }) => <span>{value}</span>,
}));

const { Manual, Synchronization, Bangumi } = PropertyValueScope;
const property = {
  type: PropertyType.SingleLineText,
  dbValueType: StandardValueType.String,
  bizValueType: StandardValueType.String,
  order: 0,
};
const individual = {
  resourceId: 11,
  propertyPool: PropertyPool.Custom,
  propertyId: 1,
  priorities: [{ scope: Manual, fallbackOnEmpty: false }],
};
const resource = {
  id: 11,
  scopePreferences: [individual],
  properties: {
    [PropertyPool.Reserved]: {
      [ReservedProperty.Name]: {
        ...property,
        name: "Name",
        values: [
          { scope: Manual, bizValue: "Original" },
          { scope: Bangumi, bizValue: "Updated" },
        ],
      },
    },
    [PropertyPool.Custom]: {
      1: {
        ...property,
        name: "Genre",
        values: [
          { scope: Manual, bizValue: "Pinned" },
          { scope: Bangumi, bizValue: "Other" },
        ],
      },
    },
  },
};

const initialPlugins = usePluginsStore.getState();
const scopes = [Manual, Synchronization, Bangumi].map((slotId) => ({
  kind: ProviderSlotKind.PropertyValueScope,
  slotId,
  displayName: PropertyValueScope[slotId],
  effectiveDisplayName: PropertyValueScope[slotId],
  isBuiltin: slotId !== Bangumi,
  isLegacySlot: true,
  isEnabled: true,
  isActive: true,
  isUserCustom: false,
  isUnboundLegacy: false,
}));

beforeEach(() => {
  owner.mockReturnValue(undefined);
  options.mockReturnValue(undefined);
  remoteOptions.mockReturnValue({});
  usePluginsStore.getState().setValueScopes(scopes);
  getScopes.mockResolvedValue({ code: 0, data: scopes });
  setEnabled.mockImplementation(async (slotId: number, { enabled }: { enabled: boolean }) => ({
    code: 0,
    data: { ...scopes.find((s) => s.slotId === slotId), isEnabled: enabled },
  }));
});

afterEach(() => {
  cleanup();
  usePluginsStore.setState(initialPlugins, true);
  vi.clearAllMocks();
});

describe("source visibility", () => {
  it("changes visibility inline only for local global settings, retaining saved positions on reorder", async () => {
    render(<ScopePriorityModal resource={resource} onSaved={reload} />);
    const dialog = within(await screen.findByRole("dialog"));
    const action = "resourceProfile.valueSources.action";

    expect(dialog.queryByText(action)).toBeNull();
    fireEvent.click(dialog.getByText("resource.scopeOrder.tab.global"));
    fireEvent.click(dialog.getByText(action));
    await waitFor(() =>
      expect(dialog.getByText("resourceProfile.valueSources.hint")).toBeVisible(),
    );
    expect(dialog.queryByText("resourceProfile.globalScopePriority.save")).toBeNull();
    const toggle = dialog.getByRole("switch", { name: "PropertyValueScope.Synchronization" });

    await waitFor(() => expect(toggle).toBeEnabled());
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(setEnabled).toHaveBeenCalledExactlyOnceWith(Synchronization, { enabled: false });
    expect(patch).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog.getByText("resourceProfile.valueSources.back"));
    expect(dialog.queryByText("PropertyValueScope.Synchronization")).toBeNull();
    fireEvent.click(
      dialog.getAllByRole("button", { name: "resourceProfile.scopePriority.moveUp" })[1],
    );
    fireEvent.click(dialog.getByText(action));
    expect(dialog.getByText("resource.scopeOrder.discardHint")).toBeVisible();
    fireEvent.click(dialog.getByText("resource.scopeOrder.keepEditing"));
    fireEvent.click(dialog.getByText("resourceProfile.globalScopePriority.save"));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledExactlyOnceWith({
        propertyValueScopePriority: [Bangumi, Synchronization, Manual],
      }),
    );
  });

  it("keeps local switches out of remote resources and their priority order", async () => {
    owner.mockReturnValue({ isLocal: false, name: "Other" });
    remoteOptions.mockReturnValue({ data: { propertyValueScopePriority: [10042] } });
    usePluginsStore.getState().setValueScopes([
      ...scopes.map((s) => ({ ...s, isEnabled: s.slotId !== Bangumi })),
      {
        ...scopes[0],
        slotId: 10042,
        effectiveDisplayName: "Local catalogue",
        isUserCustom: true,
      },
    ]);
    render(<ScopePriorityModal initialTarget="global" resource={resource} />);
    const dialog = within(await screen.findByRole("dialog"));

    expect(dialog.queryByText("resourceProfile.valueSources.action")).toBeNull();
    expect(dialog.getByText("PropertyValueScope.Bangumi")).toBeInTheDocument();
    expect(dialog.queryByText("Local catalogue")).toBeNull();
    expect(dialog.getByText("resourceProfile.scopePriority.unknownScope")).toBeInTheDocument();
    expect(getScopes).not.toHaveBeenCalled();
  });

  it("drops deleted custom sources from global and explicit orders without losing hidden or registered choices", async () => {
    const deleted = 10015;
    const retained = 10016;
    const saved = [Manual, deleted, Synchronization, retained, Bangumi];

    options.mockReturnValue({
      propertyValueScopePriority: saved,
      propertyScopePriorities: {
        [globalScopeKey]: saved.map((scope) => ({ scope, fallbackOnEmpty: true })),
      },
    });
    usePluginsStore
      .getState()
      .setValueScopes([
        ...scopes.map((s) => ({ ...s, isEnabled: s.slotId !== Synchronization })),
        { ...scopes[0], slotId: retained, effectiveDisplayName: "Curated", isUserCustom: true },
      ]);
    render(<ScopePriorityModal />);
    const dialog = within(await screen.findByRole("dialog"));

    expect(dialog.getByText("Curated")).toBeInTheDocument();
    expect(dialog.queryByText("resourceProfile.scopePriority.unknownScope")).toBeNull();
    expect(dialog.queryByText("PropertyValueScope.Synchronization")).toBeNull();
    fireEvent.click(
      dialog.getAllByRole("button", { name: "resourceProfile.scopePriority.moveUp" })[1],
    );
    fireEvent.click(dialog.getByText("resourceProfile.globalScopePriority.save"));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledExactlyOnceWith({
        propertyValueScopePriority: [retained, Synchronization, Manual, Bangumi],
      }),
    );
  });

  it("skips hidden sources in previews while retaining an explicit order and its fallback flags", async () => {
    const hidden = new Set([Bangumi]);
    const rules = {
      [globalScopeKey]: [
        { scope: Bangumi, fallbackOnEmpty: true },
        { scope: Manual, fallbackOnEmpty: true },
        { scope: Synchronization, fallbackOnEmpty: false },
      ],
    };
    const preview = scopeOrderState(
      resource,
      [Manual, Bangumi],
      propertyRows(resource),
      "global",
      undefined,
      rules,
      hidden,
    );

    expect(preview.preview[0].after?.scope).toBe(Manual);
    expect(preview.order).toEqual(rules[globalScopeKey]);
    expect(preview.dirty).toBe(false);
  });
});

describe("resource source order", () => {
  it("previews a reorder before saving one owner-scoped preference and keeps hidden sources", async () => {
    render(<ScopePriorityModal resource={resource} onSaved={reload} />);
    const dialog = within(await screen.findByRole("dialog"));
    const save = dialog.getByText("resource.scopeOrder.save");

    expect(save).toBeDisabled();
    await waitFor(() => expect(dialog.getByText("Original")).toBeVisible());
    expect(dialog.queryByText("PropertyValueScope.Synchronization")).toBeNull();
    fireEvent.click(
      dialog.getAllByRole("button", { name: "resourceProfile.scopePriority.moveUp" })[1],
    );
    expect(dialog.getByText("Updated")).toBeVisible();
    expect(dialog.getByText("Pinned")).toBeVisible();
    expect(dialog.queryByText("Other")).toBeNull();
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(save);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(put).toHaveBeenCalledExactlyOnceWith(11, {
      ...resourceScopeKey,
      priorities: [Bangumi, Synchronization, Manual].map((scope) => ({
        scope,
        fallbackOnEmpty: true,
      })),
    });
    expect(reset).not.toHaveBeenCalled();
  });

  it("previews inheritance before deleting just the resource default", async () => {
    const saved = {
      ...resourceScopeKey,
      resourceId: 11,
      priorities: [{ scope: Bangumi, fallbackOnEmpty: true }],
    };

    render(
      <ScopePriorityModal
        resource={{ ...resource, scopePreferences: [saved, individual] }}
        onSaved={reload}
      />,
    );
    const dialog = within(await screen.findByRole("dialog"));

    await waitFor(() => expect(dialog.getByText("Updated")).toBeVisible());
    fireEvent.click(dialog.getByText("resource.scopeOrder.inherit"));
    expect(dialog.getByText("Original")).toBeVisible();
    expect(dialog.getByText("Pinned")).toBeVisible();
    expect(reset).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByText("resource.scopeOrder.save"));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(reset).toHaveBeenCalledExactlyOnceWith(11, resourceScopeKey);
    expect(put).not.toHaveBeenCalled();
  });
});

describe("switching between levels", () => {
  it("keeps the global arrow on the global property tab and never writes a resource preference", async () => {
    render(<ScopePriorityModal resource={resource} onSaved={reload} />);
    const dialog = within(await screen.findByRole("dialog"));

    fireEvent.click(dialog.getByText("resource.scopeOrder.tab.global"));
    fireEvent.click(
      dialog.getAllByRole("button", { name: "resource.scopeOrder.editGlobalProperty" })[0],
    );
    expect(dialog.getByText("resource.scopeOrder.tab.globalProperty")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(dialog.getByText("PropertyPool.Abbreviation.Reserved")).toBeInTheDocument();
    fireEvent.click(dialog.getAllByRole("button", { name: "resource.scopeOrder.onlyLabel" })[1]);
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByText("resource.scopeOrder.saveGlobalProperty"));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    const priorities = [{ scope: Bangumi, fallbackOnEmpty: true }];

    expect(patch).toHaveBeenCalledExactlyOnceWith({
      propertyScopePreference: {
        propertyPool: PropertyPool.Reserved,
        propertyId: ReservedProperty.Name,
        priorities,
      },
    });
    expect(update).toHaveBeenCalledWith({
      propertyScopePriorities: {
        [`${PropertyPool.Reserved}-${ReservedProperty.Name}`]: priorities,
      },
    });
    expect(put).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
  });

  it("keeps a dirty draft until the user explicitly discards it and saves only the new target", async () => {
    render(<ScopePriorityModal resource={resource} onSaved={reload} />);
    const dialog = within(await screen.findByRole("dialog"));

    fireEvent.click(
      dialog.getAllByRole("button", { name: "resourceProfile.scopePriority.moveUp" })[1],
    );
    fireEvent.click(dialog.getByText("resource.scopeOrder.tab.global"));
    expect(dialog.getByRole("alert")).toHaveTextContent("resource.scopeOrder.discardHint");
    expect(dialog.getByText("resource.scopeOrder.save")).toBeDisabled();
    fireEvent.click(dialog.getByText("resource.scopeOrder.keepEditing"));
    expect(dialog.getByText("Updated")).toBeInTheDocument();
    fireEvent.click(dialog.getByText("resource.scopeOrder.tab.global"));
    fireEvent.click(dialog.getByText("resource.scopeOrder.discard"));
    expect(dialog.getByText("Original")).toBeInTheDocument();
    expect(dialog.getByText("resourceProfile.globalScopePriority.save")).toBeDisabled();

    fireEvent.click(dialog.getByText("resource.scopeOrder.tab.resource"));
    fireEvent.click(dialog.getAllByRole("button", { name: "resource.scopeOrder.editProperty" })[0]);
    fireEvent.click(dialog.getAllByRole("button", { name: "resource.scopeOrder.onlyLabel" })[1]);
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByText("resource.scopeOrder.saveProperty"));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(put).toHaveBeenCalledExactlyOnceWith(11, {
      propertyPool: PropertyPool.Reserved,
      propertyId: ReservedProperty.Name,
      priorities: [{ scope: Bangumi, fallbackOnEmpty: true }],
    });
    expect(reset).not.toHaveBeenCalled();
  });

  it("opens at a property and restores its resource order without removing that resource default", async () => {
    const saved = {
      ...resourceScopeKey,
      resourceId: 11,
      priorities: [{ scope: Bangumi, fallbackOnEmpty: true }],
    };

    render(
      <ScopePriorityModal
        initialTarget={{ pool: PropertyPool.Custom, id: 1 }}
        resource={{ ...resource, scopePreferences: [saved, individual] }}
        onSaved={reload}
      />,
    );
    const dialog = within(await screen.findByRole("dialog"));

    expect(dialog.getByText("resource.scopeOrder.tab.property")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(dialog.getByText("resource.scopeOrder.inherit"));
    expect(dialog.getByText("resource.scopeOrder.inheritedFrom")).toBeInTheDocument();
    expect(
      dialog.getByText("PropertyValueScope.Manual → PropertyValueScope.Bangumi"),
    ).toHaveAttribute("role", "status");
    fireEvent.click(dialog.getByText("resource.scopeOrder.saveProperty"));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(reset).toHaveBeenCalledExactlyOnceWith(11, {
      propertyPool: PropertyPool.Custom,
      propertyId: 1,
    });
    expect(put).not.toHaveBeenCalled();
  });

  it("keeps an empty cutoff in the list and stops the preview at it", async () => {
    render(
      <ScopePriorityModal
        initialTarget={{ pool: PropertyPool.Reserved, id: ReservedProperty.Name }}
        resource={resource}
      />,
    );
    const dialog = within(await screen.findByRole("dialog"));

    fireEvent.click(dialog.getByText("resource.scopeOrder.showEmpty"));
    fireEvent.click(
      dialog.getAllByRole("button", { name: "resourceProfile.scopePriority.moveUp" })[1],
    );
    fireEvent.click(dialog.getAllByRole("switch")[0]);
    expect(dialog.getByText("property.scopePreference.currentlyBlank")).toBeInTheDocument();
    fireEvent.click(dialog.getByText("resource.scopeOrder.saveProperty"));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][1].priorities).toEqual([
      { scope: Synchronization, fallbackOnEmpty: false },
      { scope: Manual, fallbackOnEmpty: true },
      { scope: Bangumi, fallbackOnEmpty: true },
    ]);
  });
});

describe("source exclusion and empty fallback", () => {
  it.each([
    ["global", "resourceProfile.globalScopePriority.save"],
    ["resource", "resource.scopeOrder.save"],
  ] as const)(
    "edits, previews and saves a restricted %s order without touching the individual rule",
    async (target, saveKey) => {
      render(<ScopePriorityModal initialTarget={target} resource={resource} onSaved={reload} />);
      const dialog = within(await screen.findByRole("dialog"));
      const buttons = (name: string) =>
        dialog.getAllByRole("button", { name: "resource.scopeOrder." + name });

      if (target === "resource") fireEvent.click(dialog.getByText("resource.scopeOrder.showEmpty"));
      fireEvent.click(buttons("remove")[0]);
      expect(dialog.getByText("Updated")).toBeInTheDocument();
      expect(dialog.getByText("Pinned")).toBeInTheDocument();
      expect(dialog.getByText("resource.scopeOrder.excluded")).toBeInTheDocument();
      fireEvent.click(buttons("add")[0]);
      expect(dialog.queryByText("resource.scopeOrder.excluded")).toBeNull();
      fireEvent.click(buttons("remove")[2]);
      fireEvent.click(dialog.getAllByRole("switch")[0]);
      expect(dialog.getByText("property.scopePreference.currentlyBlank")).toBeInTheDocument();
      expect(dialog.getByText("Pinned")).toBeInTheDocument();
      expect(dialog.queryByText("Updated")).toBeNull();
      expect(patch).not.toHaveBeenCalled();
      expect(put).not.toHaveBeenCalled();
      fireEvent.click(dialog.getByText(saveKey));
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
      const priorities = [
        { scope: Synchronization, fallbackOnEmpty: false },
        { scope: Bangumi, fallbackOnEmpty: true },
      ];

      if (target === "resource") {
        expect(put).toHaveBeenCalledExactlyOnceWith(11, { ...resourceScopeKey, priorities });
        expect(patch).not.toHaveBeenCalled();
      } else {
        expect(patch).toHaveBeenCalledExactlyOnceWith({
          propertyScopePreference: { ...resourceScopeKey, priorities },
        });
        expect(put).not.toHaveBeenCalled();
        expect(update).toHaveBeenCalledWith({
          propertyScopePriorities: { [globalScopeKey]: priorities },
          propertyValueScopePriority: [Synchronization, Bangumi],
        });
      }
    },
  );

  it("keeps the entire list, cutoffs and excluded sources when inheriting and restoring", () => {
    const rows = propertyRows(resource);
    const global = [Manual, Synchronization, Bangumi];
    const priorities = [
      { scope: Synchronization, fallbackOnEmpty: false },
      { scope: Bangumi, fallbackOnEmpty: true },
    ];
    const rules = { [globalScopeKey]: priorities };

    for (const target of [
      "global",
      "resource",
      { global: true, pool: PropertyPool.Reserved, id: ReservedProperty.Name },
      { pool: PropertyPool.Reserved, id: ReservedProperty.Name },
    ] as const) {
      const state = scopeOrderState(resource, global, rows, target, undefined, rules);

      expect(state.order).toEqual(priorities);
      expect(state.preview[0].after).toBeUndefined();
      expect(state.dirty).toBe(false);
    }
    const saved = { ...resourceScopeKey, resourceId: resource.id, priorities };
    const overridden = { ...resource, scopePreferences: [saved, individual] };
    const savedState = scopeOrderState(overridden, global, rows, "resource", undefined);

    expect(savedState.order).toEqual(priorities);
    expect(savedState.preview[0].after).toBeUndefined();
    expect(
      scopeOrderState(overridden, global, rows, "resource", null).preview[0].after?.scope,
    ).toBe(Manual);
  });
});
