import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BakaUIProvider } from "@/components/bakaui-next";
import InstanceValueScopesPanel from "@/components/PluginHost/InstanceValueScopesPanel";
import {
  ProviderSlotKind,
  resolveDynamicScopeLabel,
  usePluginsStore,
  type ProviderSlotEntry,
} from "@/stores/plugins";

const getInstanceValueScopes = vi.hoisted(() => vi.fn());
const setInstanceValueScopeEnabled = vi.hoisted(() => vi.fn());
const createCustomValueScope = vi.hoisted(() => vi.fn());
const renameCustomValueScope = vi.hoisted(() => vi.fn());
const deleteCustomValueScope = vi.hoisted(() => vi.fn());

vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params?.id !== undefined ? `${key}#${String(params.id)}` : key,
  }),
}));
vi.mock("@/sdk/BApi", () => ({
  default: {
    plugins: {
      getInstanceValueScopes,
      setInstanceValueScopeEnabled,
      createCustomValueScope,
      renameCustomValueScope,
      deleteCustomValueScope,
    },
  },
}));

const initialStore = usePluginsStore.getState();

const sampleScopes: ProviderSlotEntry[] = [
  {
    kind: ProviderSlotKind.PropertyValueScope,
    slotId: 0,
    displayName: "Manual",
    effectiveDisplayName: "Manual",
    isBuiltin: true,
    isLegacySlot: true,
    isActive: true,
    isUnboundLegacy: false,
    isEnabled: true,
    isUserCustom: false,
  },
  {
    kind: ProviderSlotKind.PropertyValueScope,
    slotId: 1006,
    pluginId: "core.tmdb",
    displayName: "TMDB",
    effectiveDisplayName: "TMDB",
    isBuiltin: true,
    isLegacySlot: true,
    isActive: true,
    isUnboundLegacy: false,
    isEnabled: true,
    isUserCustom: false,
  },
  {
    kind: ProviderSlotKind.PropertyValueScope,
    slotId: 1001,
    displayName: "Legacy Catalog",
    effectiveDisplayName: "Legacy Catalog",
    isBuiltin: false,
    isLegacySlot: true,
    isActive: false,
    isUnboundLegacy: true,
    isEnabled: true,
    isUserCustom: false,
  },
  {
    kind: ProviderSlotKind.PropertyValueScope,
    slotId: 10042,
    pluginId: "user.scope-10042",
    displayName: "Curator Notes",
    effectiveDisplayName: "Curator Notes",
    isBuiltin: false,
    isLegacySlot: false,
    isActive: true,
    isUnboundLegacy: false,
    isEnabled: true,
    isUserCustom: true,
  },
];

describe("InstanceValueScopesPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePluginsStore.setState(initialStore, true);
    getInstanceValueScopes.mockResolvedValue({ code: 0, data: sampleScopes });
    renameCustomValueScope.mockResolvedValue({ code: 0 });
    deleteCustomValueScope.mockResolvedValue({ code: 0 });
    setInstanceValueScopeEnabled.mockImplementation((slotId: number, body: { enabled: boolean }) =>
      Promise.resolve({
        code: 0,
        data: {
          ...sampleScopes.find((s) => s.slotId === slotId)!,
          isEnabled: body.enabled,
        },
      }),
    );
    createCustomValueScope.mockResolvedValue({
      code: 0,
      data: {
        kind: ProviderSlotKind.PropertyValueScope,
        slotId: 10043,
        pluginId: "user.scope-10043",
        displayName: "Japanese Raw",
        effectiveDisplayName: "Japanese Raw",
        isBuiltin: false,
        isLegacySlot: false,
        isActive: true,
        isUnboundLegacy: false,
        isEnabled: true,
        isUserCustom: true,
      },
    });
  });

  afterEach(() => {
    cleanup();
    usePluginsStore.setState(initialStore, true);
  });

  it("locks Manual (slot 0), toggles plugin scopes, and creates custom pure-data scopes", async () => {
    render(
      <BakaUIProvider locale="en" theme="dark">
        <InstanceValueScopesPanel />
      </BakaUIProvider>,
    );

    const manualRow = await screen.findByTestId("value-scope-row-0");
    const manualSwitch = within(manualRow).getByRole("switch");

    expect(manualSwitch).toBeDisabled();
    expect(manualSwitch).toBeChecked();
    expect(screen.getByTestId("instance-value-scopes-panel")).not.toHaveTextContent(
      /#\d+|core\.tmdb|user\.scope-/,
    );

    const tmdbRow = screen.getByTestId("value-scope-row-1006");
    const tmdbSwitch = within(tmdbRow).getByRole("switch");

    expect(tmdbSwitch).not.toBeDisabled();
    fireEvent.click(tmdbSwitch);

    await waitFor(() =>
      expect(setInstanceValueScopeEnabled).toHaveBeenCalledWith(1006, { enabled: false }),
    );

    await waitFor(() => expect(tmdbSwitch).not.toBeChecked());
    fireEvent.click(screen.getByRole("button", { name: "resourceProfile.valueSources.create" }));
    const input = screen.getByLabelText("resourceProfile.valueSources.newName");

    fireEvent.change(input, { target: { value: "Japanese Raw" } });
    fireEvent.click(screen.getByRole("button", { name: "common.action.save" }));

    await waitFor(() =>
      expect(createCustomValueScope).toHaveBeenCalledWith({ displayName: "Japanese Raw" }),
    );
  });

  it("requires confirmation to delete and keeps edits available after a failed rename", async () => {
    renameCustomValueScope.mockResolvedValueOnce({ code: 1 });
    render(<InstanceValueScopesPanel />);
    const row = within(await screen.findByTestId("value-scope-row-10042"));

    fireEvent.click(row.getByRole("button", { name: "common.action.edit Curator Notes" }));
    const input = row.getByLabelText("resourceProfile.valueSources.rename");

    fireEvent.change(input, { target: { value: " Edited " } });
    fireEvent.click(row.getByRole("button", { name: "common.action.save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "resourceProfile.valueSources.failed",
    );
    expect(input).toHaveValue(" Edited ");
    fireEvent.click(row.getByRole("button", { name: "common.action.save" }));
    await waitFor(() => expect(renameCustomValueScope).toHaveBeenCalledTimes(2));
    expect(renameCustomValueScope).toHaveBeenLastCalledWith(10042, { displayName: "Edited" });
    fireEvent.click(await row.findByRole("button", { name: "common.action.delete Curator Notes" }));
    expect(deleteCustomValueScope).not.toHaveBeenCalled();
    expect(row.getByRole("alert")).toHaveTextContent("resourceProfile.valueSources.deleteWarning");
    fireEvent.click(row.getByRole("button", { name: "common.action.delete" }));
    await waitFor(() => expect(deleteCustomValueScope).toHaveBeenCalledExactlyOnceWith(10042));
  });

  it("uses readable source names without exposing provider IDs", () => {
    const t = ((k: string) => k) as unknown as Parameters<typeof resolveDynamicScopeLabel>[1];

    expect(resolveDynamicScopeLabel(0, t, sampleScopes)).toBe("PropertyValueScope.Manual");
    expect(resolveDynamicScopeLabel(10042, t, sampleScopes)).toBe("Curator Notes");
    expect(
      resolveDynamicScopeLabel(9001, t, [
        {
          kind: ProviderSlotKind.PropertyValueScope,
          slotId: 9001,
          displayName: "Archived",
          effectiveDisplayName: "Archived",
          isBuiltin: false,
          isLegacySlot: true,
          isActive: false,
          isUnboundLegacy: true,
          isEnabled: true,
          isUserCustom: false,
        },
      ]),
    ).toBe("Archived");
    expect(resolveDynamicScopeLabel(9002, t)).toBe("resourceProfile.scopePriority.unknownScope");
  });
});
