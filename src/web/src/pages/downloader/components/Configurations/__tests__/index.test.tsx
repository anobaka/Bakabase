import {withSiteFixtures} from "@/__tests__/siteFixtures";
import {ThirdPartyId as Site} from "@/sdk/constants";
import type * as HeroUI from "@heroui/react";
import type { ReactElement, ReactNode } from "react";

withSiteFixtures(Site.ExHentai);

import { Children, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ConfigurationsModal from "..";

import { ThirdPartyId } from "@/sdk/constants";

const { getDefinitions, patchOptions, successToast, globalOptions } = vi.hoisted(() => ({
  getDefinitions: vi.fn(),
  patchOptions: vi.fn(),
  successToast: vi.fn(),
  globalOptions: { data: {} as { autoStartAfterCreation?: boolean; defaultDownloadPath?: string } },
}));

vi.mock("@/components/CloudDownload/PikPakCliAccountsPanel", () => ({
  default: () => <div>PikPak account settings</div>,
}));
vi.mock("@/pages/bt-downloads/BtSettingsPanel", () => ({
  default: () => <div>BT transport settings</div>,
}));
vi.mock("@/sdk/BApi", () => ({
  default: {
    downloadTask: { getAllDownloaderDefinitions: getDefinitions },
    options: { patchDownloaderGlobalOptions: patchOptions },
  },
}));
vi.mock("@/components/NavigateButton", () => ({
  default: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/stores/options", () => ({
  useNetworkOptionsStore: (selector: (state: unknown) => unknown) =>
    selector({
      data: {
        proxy: { mode: 2, customProxyId: "global" },
        customProxies: [{ id: "global", name: "Global network", address: "http://proxy:80" }],
      },
    }),
  useDownloaderGlobalOptionsStore: (selector: (state: unknown) => unknown) =>
    selector(globalOptions),
}));
vi.mock("@/components/FileSystemSelector", () => ({
  FileSystemSelectorButton: ({
    fileSystemSelectorProps,
    children,
  }: {
    fileSystemSelectorProps: {
      defaultSelectedPath?: string;
      onSelected: (entry: { path: string }) => void;
    };
    children?: ReactNode;
  }) => (
    <button
      aria-label="choose-download-directory"
      onClick={() => fileSystemSelectorProps.onSelected({ path: "/nas-bakabase/Downloads" })}
    >
      {fileSystemSelectorProps.defaultSelectedPath || children || "Choose folder"}
    </button>
  ),
}));
vi.mock("@/components/ThirdPartyIcon", () => ({ default: () => <span /> }));
vi.mock("@/components/Chips/DevelopingChip", () => ({ default: () => null }));
vi.mock("@/pages/downloader/models", () => ({ isThirdPartyDeveloping: () => false }));
vi.mock("@heroui/react", async (importOriginal) => ({
  ...(await importOriginal<typeof HeroUI>()),
  Switch: ({
    children,
    isSelected,
    onValueChange,
  }: {
    children: ReactNode;
    isSelected: boolean;
    onValueChange: (selected: boolean) => void;
  }) => (
    <label>
      <input
        checked={isSelected}
        type="checkbox"
        onChange={(event) => onValueChange(event.target.checked)}
      />
      {children}
    </label>
  ),
}));
vi.mock("@/components/ThirdPartyConfig", () => ({
  ExHentaiConfigField: {
    Accounts: "accounts",
    DataFetch: "dataFetch",
    Download: "download",
    OriginalImages: "originalImages",
    PostProcessing: "postProcessing",
  },
  DLsiteConfigField: { Accounts: "accounts", DataFetch: "dataFetch", Download: "download" },
  SteamConfigField: { Accounts: "accounts" },
  ExHentaiConfigPanel: ({ fields }: { fields: string[] }) => (
    <div data-exhentai-fields={fields.join(",")}>ExHentai settings</div>
  ),
  DLsiteConfigPanel: () => <div>DLsite settings</div>,
  SteamConfigPanel: () => <div>Steam settings</div>,
  BilibiliConfigPanel: () => <div>Bilibili settings</div>,
  PixivConfigPanel: () => <div>Pixiv settings</div>,
  FanboxConfigPanel: () => <div>Fanbox settings</div>,
  FantiaConfigPanel: () => <div>Fantia settings</div>,
  CienConfigPanel: () => <div>Cien settings</div>,
  PatreonConfigPanel: () => <div>Patreon settings</div>,
  BangumiConfigPanel: () => <div>Bangumi settings</div>,
}));
vi.mock("@/components/bakaui", () => ({
  toast: { success: successToast },
  Modal: ({ children, title }: { children: ReactNode; title: string }) => (
    <div aria-label={title} role="dialog">
      {children}
    </div>
  ),
  Spinner: () => <span>Loading</span>,
  Button: ({
    children,
    onPress,
    startContent,
    ...props
  }: {
    children: ReactNode;
    onPress: () => void;
    startContent?: ReactNode;
    "aria-pressed"?: boolean;
    "aria-controls"?: string;
    "aria-label"?: string;
  }) => (
    <button
      aria-controls={props["aria-controls"]}
      aria-label={props["aria-label"]}
      aria-pressed={props["aria-pressed"]}
      onClick={onPress}
    >
      {startContent}
      {children}
    </button>
  ),
  Tab: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tabs: ({ children, defaultSelectedKey }: { children: ReactNode; defaultSelectedKey: string }) => {
    const [selected, setSelected] = useState(defaultSelectedKey);
    const tabs = Children.toArray(children) as ReactElement<{
      title: string;
      children: ReactNode;
    }>[];
    const tabKey = (tab: (typeof tabs)[number]) => String(tab.key).replace(/^\.\$/, "");

    return (
      <div>
        <div role="tablist">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              aria-selected={selected === tabKey(tab)}
              role="tab"
              onClick={() => setSelected(tabKey(tab))}
            >
              {tab.props.title}
            </button>
          ))}
        </div>
        {tabs.find((tab) => selected === tabKey(tab))?.props.children}
      </div>
    );
  },
}));

let container: HTMLDivElement;
let root: Root;
const button = (name: string) =>
  Array.from(container.querySelectorAll("button")).find((item) => item.textContent === name)!;
const choose = async (name: string) => {
  await act(async () => button(name).click());
};

beforeEach(() => {
  vi.resetAllMocks();
  globalOptions.data = { autoStartAfterCreation: false };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("downloader settings navigation", () => {
  it("opens ExHentai downloads first and switches between its shared configuration sections", async () => {
    getDefinitions.mockResolvedValue({
      data: [
        { thirdPartyId: ThirdPartyId.ExHentai },
        { thirdPartyId: ThirdPartyId.ExHentai },
        { thirdPartyId: ThirdPartyId.Steam },
      ],
    });
    await act(async () => root.render(<ConfigurationsModal />));
    expect(container.querySelectorAll("nav button")).toHaveLength(5);
    await choose("ExHentai");
    expect(button("ExHentai")).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector("[data-exhentai-fields]")).toHaveAttribute(
      "data-exhentai-fields",
      "download",
    );
    await choose("downloader.config.exHentai.originalImages");
    expect(container.querySelector("[data-exhentai-fields]")).toHaveAttribute(
      "data-exhentai-fields",
      "originalImages",
    );
    await choose("downloader.config.exHentai.postProcessing");
    expect(container.querySelector("[data-exhentai-fields]")).toHaveAttribute(
      "data-exhentai-fields",
      "postProcessing",
    );
    await choose("resourceSource.config.tab.accounts");
    expect(container.querySelector("[data-exhentai-fields]")).toHaveAttribute(
      "data-exhentai-fields",
      "accounts",
    );
    await choose("downloader.config.exHentai.requests");
    expect(container.querySelector("[data-exhentai-fields]")).toHaveAttribute(
      "data-exhentai-fields",
      "dataFetch",
    );
    await choose("Steam");
    expect(container.querySelector("[data-exhentai-fields]")).toBeNull();
    expect(container).toHaveTextContent("Steam settings");
    await choose("ExHentai");
    expect(container.querySelector("[data-exhentai-fields]")).toHaveAttribute(
      "data-exhentai-fields",
      "download",
    );
  });

  it("opens BT and HTTP independently under a non-interactive general group", async () => {
    getDefinitions.mockResolvedValue({ data: [{ thirdPartyId: ThirdPartyId.ExHentai }] });
    await act(async () => root.render(<ConfigurationsModal />));
    expect(container).not.toHaveTextContent("BT transport settings");
    expect(button("downloader.config.generalDownloads.label")).toBeUndefined();
    expect(button("downloader.config.platforms.label")).toBeUndefined();
    const groups = container.querySelectorAll('nav [role="group"]');
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveAccessibleName("downloader.config.generalDownloads.label");
    expect(groups[1]).toHaveAccessibleName("downloader.config.platforms.label");
    await choose("downloadCenter.provider.bt");
    expect(container).toHaveTextContent("BT transport settings");
    expect(button("downloadCenter.provider.bt")).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector('[role="tablist"]')).toBeNull();
    await choose("downloader.config.http.title");
    expect(button("downloader.config.http.title")).toHaveAttribute("aria-pressed", "true");
    expect(container).not.toHaveTextContent("BT transport settings");
    expect(container).toHaveTextContent("Global network");
    expect(container.querySelector('a[href="/configuration"]')).toHaveTextContent(
      "downloader.config.http.manageNetwork",
    );
    await choose("ExHentai");
    expect(container.querySelector("[data-exhentai-fields]")).toBeInTheDocument();
    await choose("downloader.config.tab.general");
    expect(container.querySelector("input[type=checkbox]")).toBeInTheDocument();
  });

  it("opens the shared account settings from the PikPak source", async () => {
    getDefinitions.mockResolvedValue({ data: [{ thirdPartyId: ThirdPartyId.PikPak }] });
    await act(async () => root.render(<ConfigurationsModal />));
    await act(async () => button("PikPak")!.click());
    expect(container).toHaveTextContent("PikPak account settings");
  });

  it("confirms the global auto-start setting after a successful save", async () => {
    getDefinitions.mockResolvedValue({ data: [] });
    patchOptions.mockResolvedValue({ code: 0 });
    await act(async () => root.render(<ConfigurationsModal />));
    vi.useFakeTimers();
    const checkbox = container.querySelector<HTMLInputElement>("input[type=checkbox]")!;

    expect(checkbox).not.toBeChecked();
    await act(async () => checkbox.click());
    expect(patchOptions).toHaveBeenCalledWith({ autoStartAfterCreation: true });
    expect(successToast).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(successToast).toHaveBeenCalledWith("thirdPartyConfig.success.saved");
  });

  it("saves the shared download directory and clears it without changing source settings", async () => {
    getDefinitions.mockResolvedValue({ data: [] });
    patchOptions.mockResolvedValue({ code: 0 });
    await act(async () => root.render(<ConfigurationsModal />));
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="choose-download-directory"]')!
        .click(),
    );
    expect(patchOptions).toHaveBeenCalledExactlyOnceWith({
      defaultDownloadPath: "/nas-bakabase/Downloads",
    });

    globalOptions.data = { defaultDownloadPath: "/nas-bakabase/Downloads" };
    await act(async () => root.render(<ConfigurationsModal />));
    expect(container).toHaveTextContent("/nas-bakabase/Downloads");
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          '[aria-label="downloader.config.defaultDownloadPath.clear"]',
        )!
        .click(),
    );
    expect(patchOptions).toHaveBeenLastCalledWith({ defaultDownloadPath: "" });

    globalOptions.data = {};
    await act(async () => root.render(<ConfigurationsModal />));
    expect(container).not.toHaveTextContent("/nas-bakabase/Downloads");
    expect(
      container.querySelector('[aria-label="downloader.config.defaultDownloadPath.clear"]'),
    ).toBeNull();
  });

  it("keeps general settings usable after a platform-load error and supports retry", async () => {
    getDefinitions
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ data: [{ thirdPartyId: ThirdPartyId.ExHentai }] });
    await act(async () => root.render(<ConfigurationsModal />));
    expect(container.querySelector('[role="alert"]')).toHaveTextContent(
      "downloader.config.platforms.loadFailed",
    );
    expect(container.querySelector("input[type=checkbox]")).toBeInTheDocument();
    await choose("downloader.config.platforms.retry");
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await choose("ExHentai");
    expect(container.querySelector("[data-exhentai-fields]")).toHaveAttribute(
      "data-exhentai-fields",
      "download",
    );
  });
});
