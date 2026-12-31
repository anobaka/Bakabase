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
      renameCustomValueScope: vi.fn(),
      deleteCustomValueScope: vi.fn(),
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

    const tmdbRow = screen.getByTestId("value-scope-row-1006");
    const tmdbSwitch = within(tmdbRow).getByRole("switch");

    expect(tmdbSwitch).not.toBeDisabled();
    fireEvent.click(tmdbSwitch);

    await waitFor(() =>
      expect(setInstanceValueScopeEnabled).toHaveBeenCalledWith(1006, { enabled: false }),
    );

    const input = screen.getByLabelText("plugins.scopes.createLabel");

    fireEvent.change(input, { target: { value: "Japanese Raw" } });
    fireEvent.click(screen.getByRole("button", { name: "plugins.scopes.createAction" }));

    await waitFor(() =>
      expect(createCustomValueScope).toHaveBeenCalledWith({ displayName: "Japanese Raw" }),
    );
  });

  it("resolves dynamic custom and unbound legacy scope labels without losing built-in keys", () => {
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
    ).toBe("Archived (#9001)");
  });
});
