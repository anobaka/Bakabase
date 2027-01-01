import { withSiteFixtures } from "@/__tests__/siteFixtures";
import { ThirdPartyId as Site } from "@/sdk/constants";

import { HeroUIProvider } from "@heroui/react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

withSiteFixtures(Site.Bilibili, Site.ExHentai, Site.Pixiv, Site.Steam, Site.Tmdb);

import ThirdPartyConfigurationPage from "..";

import { asideMenuConfig } from "@/layouts/BasicLayout/components/PageNav/components/AntdMenu/menuConfig";
import {
  buildVisibleNavigationMenu,
  mergeNavigationLayout,
} from "@/layouts/BasicLayout/components/PageNav/components/AntdMenu/navigationLayout";
import { ResourceSource, ThirdPartyId } from "@/sdk/constants";
import { ProviderSlotKind, usePluginsStore } from "@/stores/plugins";

vi.mock("@/components/ThirdPartyConfig/PluginSettings", () => ({
  default: ({ plugin }: { plugin: { name: string } }) => (
    <input aria-label={plugin.name + " setting"} defaultValue="" />
  ),
}));
vi.mock("@/components/ThirdPartyIcon", () => ({
  default: () => <span data-testid="source-icon" />,
}));
vi.mock("@/components/ThirdPartyConfig/platforms/BaiduNetdiskConfig", () => ({
  default: () => <div data-testid="cloud-source-settings">baidu</div>,
}));
vi.mock("@/components/ThirdPartyConfig/platforms/CloudSourceConfig", () => ({
  default: ({ providerId }: { providerId: string }) => (
    <div data-testid="cloud-source-settings">{providerId}</div>
  ),
}));
vi.mock("@/components/ThirdPartyConfig", () => {
  const panel = (name: string) => () => <input aria-label={`${name} setting`} defaultValue="" />;

  return Object.fromEntries(
    [
      "AvSources",
      "Bangumi",
      "Bilibili",
      "Cien",
      "DLsite",
      "ExHentai",
      "Fanbox",
      "Fantia",
      "Patreon",
      "Pixiv",
      "SoulPlus",
      "Steam",
      "Tmdb",
    ].map((name) => [`${name}ConfigPanel`, panel(name)]),
  );
});

const storageKey = "thirdPartyConfig.selectedTab";
const originalWidth = window.innerWidth;
const renderPage = () =>
  render(
    <HeroUIProvider disableAnimation>
      <ThirdPartyConfigurationPage />
    </HeroUIProvider>,
  );

describe("third-party configuration navigation", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    cleanup();
    usePluginsStore.setState({
      descriptors: [],
      descriptorsLoaded: false,
      descriptorsLoading: false,
    });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
  });

  it("restores the saved source and exposes only its configuration panel", () => {
    localStorage.setItem(storageKey, "pixiv");
    renderPage();

    expect(screen.getByRole("tab", { name: "Pixiv" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getByRole("textbox", { name: "Pixiv setting" })).toBeInTheDocument();
    expect(screen.getByRole("tablist")).toHaveAccessibleName(
      "thirdPartyConfig.navigation.source.label",
    );
    expect(screen.getByRole("tablist")).toHaveAttribute("aria-orientation", "vertical");
  });

  it.each([
    ["enum.thirdPartyId.pikPak PikPak CLI · rclone", "pikpak"],
    ["enum.thirdPartyId.pixeldrain", "pixeldrain"],
    ["OneDrive SharePoint", "oneDrive"],
    ["enum.thirdPartyId.baiduNetdisk BaiduPCS-Go", "baidu"],
    ["enum.thirdPartyId.googleDrive", "googleDrive"],
    ["enum.thirdPartyId.gofile", "gofile"],
    ["enum.thirdPartyId.teraBox TeraBox CLI", "terabox"],
  ])("opens shared preparation settings for %s", async (accessibleName, providerId) => {
    const user = userEvent.setup();

    renderPage();
    const tab = screen.getByRole("tab", { name: accessibleName });

    await user.click(tab);
    if (providerId === "baidu") expect(within(tab).getByText("BaiduPCS-Go")).toBeInTheDocument();
    if (providerId === "oneDrive") expect(within(tab).getByText("SharePoint")).toBeInTheDocument();
    if (providerId === "terabox")
      expect(within(tab).getByText("cloudDownload.integration.unavailable")).toBeInTheDocument();
    expect(screen.getByTestId("cloud-source-settings")).toHaveTextContent(providerId);
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(localStorage.getItem(storageKey)).toBe(providerId);
  });

  it("falls back from a stale stored source and persists full-row tab selection", async () => {
    localStorage.setItem(storageKey, "removed-source");
    const user = userEvent.setup();

    renderPage();

    expect(screen.getByRole("textbox", { name: "Bilibili setting" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Steam" }));
    expect(screen.getByRole("textbox", { name: "Steam setting" })).toBeInTheDocument();
    expect(localStorage.getItem(storageKey)).toBe("steam");
  });

  it("supports vertical keyboard navigation and syncs the compact source selector", async () => {
    const user = userEvent.setup();

    renderPage();
    act(() => screen.getByRole("tab", { name: "Bilibili" }).focus());
    await user.keyboard("{ArrowDown}");

    expect(screen.getByRole("tab", { name: "ExHentai" })).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "ExHentai setting" })).toBeInTheDocument();
    expect(localStorage.getItem(storageKey)).toBe("exhentai");
    expect(
      screen.getByRole("button", { name: /thirdPartyConfig.navigation.source.label/ }),
    ).toHaveTextContent("ExHentai");
  });

  it("changes the shared selection using the compact selector", async () => {
    const user = userEvent.setup();

    renderPage();
    await user.click(
      screen.getByRole("button", { name: /thirdPartyConfig.navigation.source.label/ }),
    );
    await user.click(await screen.findByRole("option", { name: "TMDB" }));

    expect(screen.getByRole("textbox", { name: "Tmdb setting" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "TMDB" })).toHaveAttribute("aria-selected", "true");
    expect(localStorage.getItem(storageKey)).toBe("tmdb");
  });

  it("keeps a single mounted form while the viewport changes", async () => {
    renderPage();
    const field = screen.getByRole("textbox", { name: "Bilibili setting" });

    fireEvent.change(field, { target: { value: "editing" } });
    act(() => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
      window.dispatchEvent(new Event("resize"));
    });

    expect(screen.getByRole("textbox", { name: "Bilibili setting" })).toBe(field);
    expect(field).toHaveValue("editing");
    expect(within(screen.getByRole("tabpanel")).getAllByRole("textbox")).toHaveLength(1);
  });

  it("still switches sources when browser storage is unavailable", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const user = userEvent.setup();

    renderPage();

    await user.click(screen.getByRole("tab", { name: "Steam" }));
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Steam setting" })).toBeInTheDocument(),
    );
  });

  it("hides disabled or uninstalled site plugin tabs while keeping active plugins and cloud drives", () => {
    usePluginsStore.setState({
      descriptorsLoaded: true,
      descriptorsLoading: false,
      descriptors: [
        {
          id: "core.steam",
          publisher: "core",
          name: "Steam",
          effectiveDisplayName: "Steam",
          version: "2.5.0",
          runtimeKind: 1,
          isBuiltIn: true,
          capabilities: 0,
          hasIcon: false,
          supportsProxy: false,
          enhancerTargets: [],
          downloaderTaskTypes: [],
          subscriptions: [],
          workflowItemTypes: [],
          workflowActivities: [],
          slotBindings: [
            {
              kind: ProviderSlotKind.ResourceSource,
              slotId: ResourceSource.Steam,
              isLegacySlot: true,
            },
            { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.Steam, isLegacySlot: true },
          ],
        },
      ],
    });

    renderPage();

    expect(screen.getByRole("tab", { name: "Steam" })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "enum.thirdPartyId.baiduNetdisk BaiduPCS-Go" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Bilibili" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "ExHentai" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "DLsite" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "TMDB" })).not.toBeInTheDocument();
  });

  it("hides legacy sidebar platform menus when their owning plugins are disabled or uninstalled", () => {
    const translate = (key: string) => key;
    const layout = mergeNavigationLayout(asideMenuConfig, undefined, translate);
    const activeSlots = new Set([`${ProviderSlotKind.ResourceSource}:${ResourceSource.Steam}`]);

    const visible = buildVisibleNavigationMenu(
      asideMenuConfig,
      layout,
      {
        isPureClient: false,
        isLocalNode: true,
        isPluginSlotActive: (slot) => activeSlots.has(`${slot.kind}:${slot.slotId}`),
      },
      translate,
    );

    const otherPlatforms = visible.find((group) => group.name === "menu.otherPlatforms");
    const childPaths = (otherPlatforms?.children ?? []).map((child) => child.path);

    expect(childPaths).toContain("/platform-holdings");
    expect(childPaths).toContain("/steam-apps");
    expect(childPaths).not.toContain("/dlsite-works");
    expect(childPaths).not.toContain("/exhentai-galleries");
  });
});
