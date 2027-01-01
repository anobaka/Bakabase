import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { theme } from "antd";
import { createPortal } from "react-dom";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BakabaseContextProvider, { useBakabaseContext } from "../BakabaseContextProvider";

import { useBakaUI } from "@/components/bakaui-next/provider";
import BApi from "@/sdk/BApi";
import i18n from "@/i18n";
import { initAnalytics } from "@/services/Analytics";
import { UiTheme } from "@/sdk/constants";
import { useAppOptionsStore } from "@/stores/options";
import { useRemoteAccessStore } from "@/stores/remoteAccess";

vi.mock("@/components/SignalR/UIHubConnection", () => ({ UIHubConnection: () => null }));
vi.mock("@/services/Analytics", () => ({ initAnalytics: vi.fn() }));
vi.mock("@/components/Window", () => ({ default: () => null }));

function PortalControl({ onDestroyed }: { onDestroyed?: () => void }) {
  const { theme, locale } = useBakaUI();

  return <button onClick={onDestroyed}>{theme + "/" + locale}</button>;
}

function ThemeProbe() {
  const { isDarkMode, createPortal: open } = useBakabaseContext();
  const { token } = theme.useToken();

  return (
    <>
      <button onClick={() => open(PortalControl, {})}>Open editor</button>
      <span data-testid="shell">{isDarkMode ? "dark" : "light"}</span>
      {createPortal(<div data-testid="overlay">{token.colorBgContainer}</div>, document.body)}
    </>
  );
}

type OptionsResponse = Awaited<ReturnType<typeof BApi.options.getAppOptions>>;
const response = (uiTheme: UiTheme): OptionsResponse => ({
  code: 0,
  data: {
    ...useAppOptionsStore.getInitialState().data,
    uiTheme,
    version: "2",
    language: "en",
    enableAnonymousDataTracking: false,
  },
});

function renderShell() {
  render(
    <MemoryRouter>
      <BakabaseContextProvider>
        <ThemeProbe />
      </BakabaseContextProvider>
    </MemoryRouter>,
  );
}

function start() {
  let finish!: (r: OptionsResponse) => void;

  vi.spyOn(BApi.options, "getAppOptions").mockImplementation(
    () =>
      new Promise<OptionsResponse>((resolve) => {
        finish = resolve;
      }),
  );
  renderShell();

  return (preference: UiTheme) => act(async () => finish(response(preference)));
}

function expectTheme(mode: "dark" | "light") {
  const { colorBgContainer } = theme.getDesignToken({
    algorithm: mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm,
  });

  expect(document.documentElement).toHaveClass(mode, `iw-theme-${mode}`);
  expect(screen.getByTestId("shell")).toHaveTextContent(mode);
  expect(screen.getByTestId("shell").parentElement).toHaveClass(mode);
  expect(screen.getByTestId("overlay")).toHaveTextContent(colorBgContainer);
}

beforeEach(() => {
  vi.spyOn(useRemoteAccessStore.getState(), "load").mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  useAppOptionsStore.setState(useAppOptionsStore.getInitialState(), true);
  localStorage.clear();
  document.documentElement.className = "";
  vi.restoreAllMocks();
});

describe("application theme", () => {
  it("provides the workspace theme and locale to root-mounted plugin editors", async () => {
    const load = start();

    await load(UiTheme.Dark);
    fireEvent.click(screen.getByText("Open editor"));
    expect(screen.getByText("dark/en")).toBeInTheDocument();
    act(() => useAppOptionsStore.getState().update({ uiTheme: UiTheme.Light }));
    fireEvent.click(screen.getByText("light/en"));
    expect(screen.queryByText("light/en")).toBeNull();
  });

  it.each([undefined, UiTheme.Light])(
    "uses the server's dark choice on the first open with cache %s",
    async (cached) => {
      if (cached != null) localStorage.setItem("bakabase-theme", String(cached));
      const load = start();

      expect(document.documentElement).toHaveClass("light");
      await load(UiTheme.Dark);
      expectTheme("dark");
      expect(localStorage.getItem("bakabase-theme")).toBe(String(UiTheme.Dark));

      act(() => useAppOptionsStore.getState().update({ uiTheme: UiTheme.Light }));
      expectTheme("light");
    },
  );

  it("retains new options if an older startup response arrives later", async () => {
    const load = start();

    act(() => useAppOptionsStore.getState().update(response(UiTheme.Dark).data!));
    expectTheme("dark");
    await load(UiTheme.Light);
    expectTheme("dark");
  });

  it.each(["denied", "no data"] as const)(
    "renders the route using its cached theme when the startup options are unavailable (%s)",
    async (result) => {
      const language = vi.spyOn(i18n, "changeLanguage");
      vi.mocked(initAnalytics).mockClear();
      localStorage.setItem("bakabase-theme", String(UiTheme.Dark));
      const request = vi.spyOn(BApi.options, "getAppOptions");

      if (result === "denied") request.mockRejectedValue({ status: 403 });
      else request.mockResolvedValue({ code: 1 });
      renderShell();
      await screen.findByTestId("shell");

      expectTheme("dark");
      expect(language).not.toHaveBeenCalled();
      expect(initAnalytics).not.toHaveBeenCalled();

      act(() => useAppOptionsStore.getState().update(response(UiTheme.Light).data!));
      expectTheme("light");
      expect(language).toHaveBeenCalledWith("en");
    },
  );

  it("completes a theme-only startup update before initializing locale and analytics", async () => {
    const language = vi.spyOn(i18n, "changeLanguage");
    vi.mocked(initAnalytics).mockClear();
    const load = start();

    act(() => useAppOptionsStore.getState().update({ uiTheme: UiTheme.Dark }));
    expect(screen.queryByTestId("shell")).toBeNull();
    expect(language).not.toHaveBeenCalled();
    expect(initAnalytics).not.toHaveBeenCalled();
    await load(UiTheme.Light);
    expectTheme("dark");
    expect(language).toHaveBeenCalledExactlyOnceWith("en");
    expect(initAnalytics).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
    expect(useAppOptionsStore.getState().data).toMatchObject({
      version: "2",
      language: "en",
      enableAnonymousDataTracking: false,
      uiTheme: UiTheme.Dark,
    });
  });

  it("uses the system preference before options arrive and follows it while selected", async () => {
    const system = Object.assign(new EventTarget(), { matches: true });
    const original = window.matchMedia;

    vi.spyOn(window, "matchMedia").mockImplementation((query) =>
      query === "(prefers-color-scheme: dark)" ? (system as MediaQueryList) : original(query),
    );

    const load = start();

    expect(document.documentElement).toHaveClass("dark");
    await load(UiTheme.FollowSystem);
    expectTheme("dark");
    expect(localStorage.getItem("bakabase-theme")).toBe(String(UiTheme.FollowSystem));
    act(() => {
      system.matches = false;
      system.dispatchEvent(new Event("change"));
    });
    expectTheme("light");
  });
});
