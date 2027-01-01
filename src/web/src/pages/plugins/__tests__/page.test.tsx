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
const rebindLegacyProviderSlot = vi.hoisted(() => vi.fn());
const uninstallPlugin = vi.hoisted(() => vi.fn());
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
      params?.name || params?.names ? `${key}:${String(params.name ?? params.names)}` : key,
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
      uninstallPlugin,
      rebindLegacyProviderSlot,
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

const legacyEntry = {
  kind: ProviderSlotKind.Enhancer,
  slotId: 6,
  displayName: "Old Archive",
  effectiveDisplayName: "Old Archive",
  isBuiltin: false,
  isLegacySlot: true,
  isActive: false,
  isUnboundLegacy: false,
  isEnabled: true,
  isUserCustom: false,
  pluginId: "old.archive",
  hasHistoricalData: true,
};

function renderPlugins() {
  render(
    <BakaUIProvider locale="en" theme="dark">
      <PluginsPage />
    </BakaUIProvider>,
  );
}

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
    uninstallPlugin.mockResolvedValue({ code: 0 });
    rebindLegacyProviderSlot.mockResolvedValue({ code: 0 });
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
    renderPlugins();

    expect(await screen.findByTestId("plugin-card-core.steam")).toBeInTheDocument();
    expect(screen.getByTestId("plugin-card-community.archive")).toBeInTheDocument();
    expect(screen.getByText("plugins.page.pendingRestartBanner")).toBeInTheDocument();

    const extSwitch = screen.getByRole("switch", { name: "Archive Catalog" });

    fireEvent.click(extSwitch);
    await waitFor(() =>
      expect(setPluginEnabled).toHaveBeenCalledWith("community.archive", { enabled: false }),
    );

    expect(screen.getByText("plugins.capability.platformHoldings")).toBeInTheDocument();
    expect(screen.getByText("plugins.capability.enhancer")).toBeInTheDocument();
    expect(
      screen.queryByText(/core\.steam|community\.archive|plugins\.(runtime|card\.provides)/),
    ).toBeNull();
    expect(screen.queryByText("plugins.action.manageValueSources")).toBeNull();
    expect(screen.queryByTestId("open-slot-inspector-btn")).toBeNull();
    expect(screen.queryByTestId("plugin-recovery")).toBeNull();
  });

  it("keeps publisher information and confirmed uninstall under the plugin's more button", async () => {
    renderPlugins();
    fireEvent.click(
      await screen.findByRole("button", { name: "plugins.action.details:Archive Catalog" }),
    );
    expect(await screen.findByText("plugins.card.publisher")).toBeInTheDocument();
    expect(screen.getByText("plugins.card.pinnedKey")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "plugins.action.uninstall" }));
    expect(await screen.findByText("plugins.uninstall.description")).toBeInTheDocument();
    expect(uninstallPlugin).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "plugins.action.uninstall" }));
    await waitFor(() =>
      expect(uninstallPlugin).toHaveBeenCalledWith("community.archive", { deleteData: false }),
    );
  });

  it("ignores hidden, disabled, unverified and unused entries when checking for missing plugins", async () => {
    getProviderSlots.mockResolvedValue({
      code: 0,
      data: [
        { ...legacyEntry, pluginId: "community.archive", isEnabled: false },
        { ...legacyEntry, pluginId: "local.disabled" },
        { ...legacyEntry, pluginId: "unused.records", hasHistoricalData: false },
        {
          ...legacyEntry,
          pluginId: undefined,
          isUnboundLegacy: true,
          hasHistoricalData: undefined,
        },
        { ...legacyEntry, pluginId: "user.notes", isUserCustom: true },
        { ...legacyEntry, pluginId: "core.system", isBuiltin: true },
      ],
    });
    const installed = await getAllPlugins();

    getAllPlugins.mockResolvedValue({
      code: 0,
      data: [
        ...installed.data,
        {
          ...installed.data[1],
          id: "local.disabled",
          state: PluginLoadState.Disabled,
          enabled: false,
        },
      ],
    });
    renderPlugins();
    await screen.findByTestId("plugin-card-local.disabled");
    expect(screen.queryByTestId("plugin-recovery")).toBeNull();
  });

  it("offers reinstall and dismissal without guessing compatibility from capabilities", async () => {
    getProviderSlots.mockResolvedValue({
      code: 0,
      data: [
        { ...legacyEntry, compatiblePluginIds: ["community.archive", "core.steam"] },
        { ...legacyEntry, kind: ProviderSlotKind.ThirdParty, slotId: 8 },
      ],
    });
    renderPlugins();
    const notice = await screen.findByTestId("plugin-recovery");

    expect(notice).toHaveTextContent("plugins.recovery.retained:Old Archive");
    expect(notice).not.toHaveTextContent(/old\.archive|#6|#8|Old Archive, Old Archive/);
    expect(screen.queryByText("plugins.recovery.choose")).toBeNull();
    const filePicker = vi.spyOn(screen.getByTestId("plugin-package-input"), "click");

    fireEvent.click(screen.getByRole("button", { name: "plugins.recovery.reinstall" }));
    expect(filePicker).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "plugins.recovery.dismiss" }));
    expect(screen.queryByTestId("plugin-recovery")).toBeNull();
    expect(rebindLegacyProviderSlot).not.toHaveBeenCalled();
  });

  it("confirms one server-approved replacement for the entire missing plugin, then refreshes", async () => {
    const installed = await getAllPlugins();

    getAllPlugins.mockResolvedValue({
      code: 0,
      data: [
        ...installed.data,
        {
          ...installed.data[1],
          id: "active.replacement",
          effectiveDisplayName: "New archive",
          pendingRestart: false,
        },
        {
          ...installed.data[1],
          id: "active.unrelated",
          effectiveDisplayName: "Unrelated",
          pendingRestart: false,
        },
      ],
    });
    getProviderSlots.mockResolvedValueOnce({
      code: 0,
      data: [
        { ...legacyEntry, hasHistoricalData: false, compatiblePluginIds: ["active.replacement"] },
        { ...legacyEntry, kind: ProviderSlotKind.ThirdParty, slotId: 8 },
      ],
    });
    renderPlugins();
    fireEvent.click(await screen.findByRole("button", { name: "plugins.recovery.choose" }));
    expect(await screen.findByText("plugins.recovery.warning")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "New archive" })).toBeChecked();
    expect(screen.getAllByRole("radio")).toHaveLength(1);
    expect(rebindLegacyProviderSlot).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "plugins.recovery.confirm" }));
    await waitFor(() =>
      expect(rebindLegacyProviderSlot).toHaveBeenCalledWith({
        kind: ProviderSlotKind.Enhancer,
        legacySlotId: 6,
        targetPluginId: "active.replacement",
      }),
    );
    expect(rebindLegacyProviderSlot).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId("plugin-recovery")).toBeNull());
    expect(getPluginUiDescriptors).toHaveBeenCalledTimes(2);
    expect(getInstanceValueScopes).toHaveBeenCalledTimes(2);
  });

  it("hides unknown IDs and retains the explicit replacement choice after a failed request", async () => {
    const installed = await getAllPlugins();

    getAllPlugins.mockResolvedValue({
      code: 0,
      data: ["First", "Second"].map((name) => ({
        ...installed.data[1],
        id: `new.${name.toLowerCase()}`,
        effectiveDisplayName: name,
        pendingRestart: false,
      })),
    });
    getProviderSlots.mockResolvedValue({
      code: 0,
      data: [
        {
          ...legacyEntry,
          pluginId: null,
          isUnboundLegacy: true,
          displayName: "#6",
          effectiveDisplayName: "#6",
          compatiblePluginIds: ["new.first", "new.second"],
        },
      ],
    });
    rebindLegacyProviderSlot.mockResolvedValueOnce({ code: 1 });
    renderPlugins();
    expect(await screen.findByTestId("plugin-recovery")).not.toHaveTextContent("#6");
    fireEvent.click(screen.getByRole("button", { name: "plugins.recovery.choose" }));
    const confirm = await screen.findByRole("button", { name: "plugins.recovery.confirm" });

    fireEvent.click(confirm);
    expect(await screen.findByText("plugins.recovery.required")).toBeInTheDocument();
    expect(rebindLegacyProviderSlot).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Second" }));
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    expect(await screen.findByText("plugins.recovery.failed")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Second" })).toBeChecked();
    expect(rebindLegacyProviderSlot).toHaveBeenCalledWith({
      kind: ProviderSlotKind.Enhancer,
      legacySlotId: 6,
      targetPluginId: "new.second",
    });
    expect(getProviderSlots).toHaveBeenCalledTimes(1);
  });

  it("only offers a missing platform when there is history, without live controls", async () => {
    const history = { ...legacyEntry, kind: ProviderSlotKind.ResourceSource };

    getProviderSlots.mockResolvedValueOnce({
      code: 0,
      data: [
        history,
        {
          ...history,
          slotId: 8,
          pluginId: "old.empty",
          effectiveDisplayName: "Empty registration",
          hasHistoricalData: false,
        },
      ],
    });
    render(
      <BakaUIProvider locale="en" theme="dark">
        <PlatformHoldingsPage />
      </BakaUIProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Old Archive" }));
    expect(screen.queryByRole("button", { name: "Empty registration" })).toBeNull();
    expect(screen.queryByRole("button", { name: "platformHoldings.action.sync" })).toBeNull();
    expect(screen.queryByRole("button", { name: "platformHoldings.action.library" })).toBeNull();
    expect(screen.queryByRole("button", { name: "platformHoldings.action.configure" })).toBeNull();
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
