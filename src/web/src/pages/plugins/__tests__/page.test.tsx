import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BakaUIProvider } from "@/components/bakaui-next";
import PluginsPage from "@/pages/plugins";
import PlatformHoldingsPage from "@/pages/platform-holdings";
import {
  PluginCapabilityFlags,
  PluginLoadState,
  PluginRuntimeKind,
  ProviderSlotKind,
  usePluginsStore,
} from "@/stores/plugins";

const getAllPlugins = vi.hoisted(() => vi.fn());
const getPluginUiDescriptors = vi.hoisted(() => vi.fn());
const getProviderSlots = vi.hoisted(() => vi.fn());
const getPluginFeeds = vi.hoisted(() => vi.fn());
const getInstanceValueScopes = vi.hoisted(() => vi.fn());
const setPluginEnabled = vi.hoisted(() => vi.fn());
const searchPlatformHoldings = vi.hoisted(() => vi.fn());
const invokePlatformHoldingAction = vi.hoisted(() => vi.fn());
const importLegacyPlatformHoldings = vi.hoisted(() => vi.fn());

vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("react-i18next", () => ({
  initReactI18next: { type: "3rdParty", init: () => {} },
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      key.startsWith("plugins.card.") && params?.name !== undefined
        ? `${key}:${String(params.name)}`
        : key,
    i18n: { language: "en-US" },
  }),
}));
vi.mock("@/sdk/BApi", () => ({
  default: {
    plugins: {
      getAllPlugins,
      getPluginUiDescriptors,
      getProviderSlots,
      getPluginFeeds,
      getInstanceValueScopes,
      setPluginEnabled,
      getPluginOptions: vi.fn().mockResolvedValue({ code: 0, data: { options: {} } }),
    },
    platformHoldings: {
      searchPlatformHoldings,
      invokePlatformHoldingAction,
      importLegacyPlatformHoldings,
      syncPlatformHoldings: vi.fn().mockResolvedValue({ code: 0 }),
    },
  },
}));

const initialStore = usePluginsStore.getState();

describe("PluginsPage & PlatformHoldingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePluginsStore.setState(initialStore, true);
    getAllPlugins.mockResolvedValue({
      code: 0,
      data: [
        {
          id: "core.steam",
          publisher: "core",
          name: "Steam",
          effectiveDisplayName: "Steam",
          version: "2.5.0",
          apiVersion: "1.0",
          runtimeKind: PluginRuntimeKind.DotNetAssembly,
          isBuiltIn: true,
          state: PluginLoadState.Loaded,
          enabled: true,
          pendingRestart: false,
          hasPinnedPublicKey: false,
          hasIcon: false,
          capabilities: PluginCapabilityFlags.AuthHttp | PluginCapabilityFlags.PlatformHoldings,
          slotBindings: [{ kind: ProviderSlotKind.ResourceSource, slotId: 2, isLegacySlot: true }],
        },
        {
          id: "community.archive",
          publisher: "community",
          name: "Archive Catalog",
          effectiveDisplayName: "Archive Catalog",
          version: "1.2.0",
          apiVersion: "1.0",
          runtimeKind: PluginRuntimeKind.JavaScriptRule,
          isBuiltIn: false,
          state: PluginLoadState.Loaded,
          enabled: true,
          pendingRestart: true,
          hasPinnedPublicKey: true,
          hasIcon: false,
          capabilities: PluginCapabilityFlags.Enhancer,
          slotBindings: [],
        },
      ],
    });
    getPluginUiDescriptors.mockResolvedValue({
      code: 0,
      data: [
        {
          id: "core.steam",
          publisher: "core",
          name: "Steam",
          effectiveDisplayName: "Steam",
          version: "2.5.0",
          runtimeKind: PluginRuntimeKind.DotNetAssembly,
          isBuiltIn: true,
          capabilities: PluginCapabilityFlags.AuthHttp | PluginCapabilityFlags.PlatformHoldings,
          hasIcon: false,
          supportsProxy: true,
          enhancerTargets: [],
          downloaderTaskTypes: [],
          subscriptions: [],
          workflowItemTypes: [],
          workflowActivities: [],
          slotBindings: [{ kind: ProviderSlotKind.ResourceSource, slotId: 2, isLegacySlot: true }],
          holdingTableSchema: {
            extraColumns: [{ key: "playtimeForever", label: "Playtime (min)", sortable: true }],
            rowActions: [{ actionId: "launch", label: "Launch Game", requiresConfirmation: false }],
          },
        },
        {
          id: "community.gallery-dl",
          publisher: "community",
          name: "Gallery Downloader",
          effectiveDisplayName: "Gallery Downloader",
          version: "1.0.0",
          runtimeKind: PluginRuntimeKind.DotNetAssembly,
          isBuiltIn: false,
          capabilities: PluginCapabilityFlags.Downloader,
          hasIcon: false,
          supportsProxy: true,
          enhancerTargets: [],
          downloaderTaskTypes: [],
          subscriptions: [],
          workflowItemTypes: [],
          workflowActivities: [],
          slotBindings: [{ kind: ProviderSlotKind.ResourceSource, slotId: 5, isLegacySlot: true }],
          holdingTableSchema: null as unknown as undefined,
        },
      ],
    });
    const sampleSlots = [
      {
        kind: ProviderSlotKind.ResourceSource,
        slotId: 2,
        pluginId: "core.steam",
        displayName: "Steam",
        effectiveDisplayName: "Steam",
        isBuiltin: true,
        isLegacySlot: true,
        isActive: true,
        isUnboundLegacy: false,
        isEnabled: true,
        isUserCustom: false,
      },
      {
        kind: ProviderSlotKind.ResourceSource,
        slotId: 5,
        pluginId: "community.gallery-dl",
        displayName: "Gallery Downloader",
        effectiveDisplayName: "Gallery Downloader",
        isBuiltin: false,
        isLegacySlot: true,
        isActive: true,
        isUnboundLegacy: false,
        isEnabled: true,
        isUserCustom: false,
      },
      {
        kind: ProviderSlotKind.Enhancer,
        slotId: 7,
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
        kind: ProviderSlotKind.ThirdParty,
        slotId: 12,
        pluginId: "core.steam",
        displayName: "Steam",
        effectiveDisplayName: "Steam",
        isBuiltin: true,
        isLegacySlot: true,
        isActive: true,
        isUnboundLegacy: false,
        isEnabled: true,
        isUserCustom: false,
      },
    ];

    getProviderSlots.mockImplementation((params?: { kind?: number }) =>
      Promise.resolve({
        code: 0,
        data:
          params?.kind !== undefined
            ? sampleSlots.filter((s) => s.kind === params.kind)
            : sampleSlots,
      }),
    );
    getPluginFeeds.mockResolvedValue({ code: 0, data: [] });
    getInstanceValueScopes.mockResolvedValue({ code: 0, data: [] });
    setPluginEnabled.mockResolvedValue({ code: 0 });
    searchPlatformHoldings.mockResolvedValue({
      code: 0,
      totalCount: 1,
      data: [
        {
          id: 77,
          sourceSlotId: 2,
          pluginId: "core.steam",
          sourceDisplayName: "Steam",
          sourceKey: "620",
          account: "gamer_01",
          title: "Portal 2",
          isLocalAvailable: true,
          localPath: "/games/Portal 2",
          isHidden: false,
          attributesJson: JSON.stringify({ playtimeForever: 480 }),
          createdAt: "2026-12-31T00:00:00Z",
          updatedAt: "2026-12-31T00:00:00Z",
        },
      ],
    });
    invokePlatformHoldingAction.mockResolvedValue({ code: 0, data: {} });
    importLegacyPlatformHoldings.mockResolvedValue({ code: 0, data: 3 });
  });

  afterEach(() => {
    cleanup();
    usePluginsStore.setState(initialStore, true);
  });

  it("renders built-in and external plugin cards, pending restart banner, and toggles state", async () => {
    render(
      <BakaUIProvider locale="en" theme="dark">
        <PluginsPage />
      </BakaUIProvider>,
    );

    expect(await screen.findByTestId("plugin-card-core.steam")).toBeInTheDocument();
    expect(screen.getByTestId("plugin-card-community.archive")).toBeInTheDocument();
    expect(screen.getByText("plugins.page.pendingRestartBanner")).toBeInTheDocument();

    const extSwitch = screen.getByRole("switch", { name: "Archive Catalog" });

    fireEvent.click(extSwitch);
    await waitFor(() =>
      expect(setPluginEnabled).toHaveBeenCalledWith("community.archive", { enabled: false }),
    );

    // Human-readable contribution chip replaces raw "Source #2" integer jargon on the card front
    expect(screen.getByText("plugins.card.providesPlatformSource:Steam")).toBeInTheDocument();

    // Opening the 4-dimension ID Slot Mapping drawer displays Enhancers, Site Identities, Platform Sources, and Value Sources
    fireEvent.click(screen.getByTestId("open-slot-inspector-btn"));
    expect(await screen.findByTestId("slot-inspector-drawer")).toBeInTheDocument();
    expect(
      screen.getByTestId(`slot-inspector-row-${ProviderSlotKind.Enhancer}:7`),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "plugins.slotsDrawer.tab.thirdParty" }));
    expect(
      await screen.findByTestId(`slot-inspector-row-${ProviderSlotKind.ThirdParty}:12`),
    ).toBeInTheDocument();
  });

  it("renders schema-driven extra columns and executes dynamic row actions on PlatformHoldingsPage", async () => {
    render(
      <BakaUIProvider locale="en" theme="dark">
        <PlatformHoldingsPage />
      </BakaUIProvider>,
    );

    expect(await screen.findByText("Portal 2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Gallery Downloader" })).toBeNull();

    // Select the dynamic "Steam" platform tab to activate its HoldingTableSchema extra columns.
    fireEvent.click(screen.getByRole("button", { name: "Steam" }));
    expect(await screen.findByText("Playtime (min)")).toBeInTheDocument();
    expect(screen.getByText("480")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Launch Game" }));
    await waitFor(() => expect(invokePlatformHoldingAction).toHaveBeenCalledWith(77, "launch", {}));

    fireEvent.click(screen.getByRole("button", { name: "platformHoldings.action.importLegacy" }));
    await waitFor(() => expect(importLegacyPlatformHoldings).toHaveBeenCalled());
  });
});
