import type { IMenuItem } from "@/layouts/BasicLayout/components/PageNav/components/AntdMenu/menuConfig";
import type { RouteMenuItem } from "@/components/routesMenuConfig";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import AntdMenu from "@/layouts/BasicLayout/components/PageNav/components/AntdMenu";
import { routesMenuConfig } from "@/components/routesMenuConfig";
import { DATA_SYNC_ROUTE } from "@/features/data-sync/routes";
import { ClientMode, RemoteAccessMode } from "@/sdk/constants";
import { useRemoteAccessStore } from "@/stores/remoteAccess";

/*
 * The multi-device mode (「多设备互联」, "Multi-device") is one menu group: the devices page, the device map, data sync
 * and downloads. Management pages require the server's
 * capability; data sync and downloads remain available in browsers and managed windows.
 */

// Every page is imported with the route config, and some reach into BApi as they load.
vi.mock("@/sdk/BApi", () => {
  const anything = (): unknown =>
    new Proxy(() => Promise.resolve({ code: 0 }), {
      get: (_, key) => (key === "then" ? undefined : anything()),
    });

  return { default: anything() };
});
// The real menu from the real route config; only the multi-device group is rendered.
vi.mock(
  "@/layouts/BasicLayout/components/PageNav/components/AntdMenu/menuConfig",
  async (importOriginal) => {
    const real = await importOriginal<{ asideMenuConfig: IMenuItem[] }>();

    return {
      ...real,
      asideMenuConfig: real.asideMenuConfig.filter((item) => item.name === "menu.system"),
    };
  },
);
vi.mock("@/core/clientApi", () => ({
  LOCAL_SWITCHER_TARGET: "local",
  clientApi: { status: vi.fn(), switcher: { list: vi.fn(), open: vi.fn() } },
}));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: vi.fn() }),
}));

const initialState = useRemoteAccessStore.getState();

afterEach(() => {
  cleanup();
  useRemoteAccessStore.setState(initialState, true);
});

const flatten = (items: RouteMenuItem[]): RouteMenuItem[] =>
  items.flatMap((item) => [item, ...flatten(item.children ?? [])]);

describe("the multi-device menu group", () => {
  it("ends with downloads after the devices page, the device map and data sync", () => {
    const group = routesMenuConfig.find((route) => route.name === "menu.system");

    expect(group?.localNodeOnly).toBeFalsy();
    expect(group?.pureClientOnly).toBeFalsy();
    expect(
      group?.children?.slice(0, 4).map((route) => [route.name, route.path, route.localNodeOnly]),
    ).toEqual([
      ["federation.devices.title", "/federation/devices", true],
      ["federation.map.title", "/federation/map", true],
      ["menu.dataSync", "/data-sync", undefined],
      ["menu.otherDevices", "/other-devices", undefined],
    ]);
    expect(group?.children?.map((route) => route.path)).toEqual(
      expect.arrayContaining(["/background-task", "/profiler", "/log"]),
    );
    const dataSync = group?.children?.find((route) => route.name === "menu.dataSync");

    expect(dataSync).toMatchObject({ path: DATA_SYNC_ROUTE, layout: "basic", menu: true });
    expect(dataSync?.component).toBeDefined();
    expect(dataSync?.pureClientOnly).toBeFalsy();
    // Moved into the group, not duplicated: every route is registered once, at its old path.
    const paths = flatten(routesMenuConfig).map((route) => route.path);

    expect(paths.filter((path) => path?.startsWith("/federation"))).toEqual([
      "/federation/devices",
      "/federation/map",
    ]);
    expect(paths.filter((path) => path === DATA_SYNC_ROUTE)).toHaveLength(1);
    expect(paths.filter((path) => path === "/other-devices")).toHaveLength(1);
    expect(
      routesMenuConfig
        .find((route) => route.name === "menu.tools")
        ?.children?.some((route) => route.path === "/other-devices"),
    ).toBe(false);
  });

  it("is in this device's own window", async () => {
    useRemoteAccessStore.setState({
      initialized: true,
      isLocal: true,
      clientMode: ClientMode.AllInOne,
    });
    render(
      <MemoryRouter>
        <AntdMenu collapsed={false} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getAllByText("menu.system")[0]);

    expect(await screen.findAllByText("federation.map.title")).not.toHaveLength(0);
    expect(screen.getAllByText("federation.devices.title")).not.toHaveLength(0);
    expect(screen.getAllByText("menu.dataSync")).not.toHaveLength(0);
    expect(screen.queryAllByText("federation.title")).toHaveLength(0);
    expect(screen.getAllByText("menu.otherDevices")).not.toHaveLength(0);
  });

  it("shows the server's multi-device pages when its API grants browser administration", () => {
    useRemoteAccessStore.setState({
      initialized: true,
      isLocal: false,
      clientMode: ClientMode.RemoteBrowser,
      federationAvailable: true,
    });
    render(
      <MemoryRouter>
        <AntdMenu collapsed={false} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "menu.system" }));
    expect(screen.getAllByText("federation.devices.title")).not.toHaveLength(0);
    expect(screen.getAllByText("federation.map.title")).not.toHaveLength(0);
    expect(screen.getAllByText("menu.dataSync")).not.toHaveLength(0);
  });

  it("keeps data sync but hides management pages in a relay or desktop LAN browser", () => {
    for (const state of [
      { clientMode: ClientMode.PureClient, clientHost: "console" as const, serverReachable: true },
      { clientMode: ClientMode.RemoteBrowser, mode: RemoteAccessMode.Unrestricted },
    ]) {
      useRemoteAccessStore.setState({
        ...initialState,
        initialized: true,
        isLocal: false,
        ...state,
      });
      render(
        <MemoryRouter>
          <AntdMenu collapsed={false} />
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByRole("button", { name: "menu.system" }));
      expect(screen.queryAllByText("menu.dataSync")).not.toHaveLength(0);
      expect(screen.queryAllByText("federation.devices.title")).toHaveLength(0);
      cleanup();
    }
  });
});
