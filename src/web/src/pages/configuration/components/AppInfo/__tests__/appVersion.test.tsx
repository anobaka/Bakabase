import type { ReactNode } from "react";
import type * as InputComponent from "@/components/bakaui/components/Input";
import type { BakabaseServiceModelsViewAppVersionCheckViewModel } from "@/sdk/Api";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import * as ReactI18next from "react-i18next";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AppInfo from "..";

import cnConfiguration from "@/locales/cn/pages/configuration.json";
import enConfiguration from "@/locales/en/pages/configuration.json";
import AppUpdateBanner from "@/layouts/BasicLayout/components/AppUpdateBanner";
import { UpdaterStatus } from "@/sdk/constants";
import { invalidateVersionCheck } from "@/stores/appVersionChecks";
import { useAppUpdaterStateStore } from "@/stores/appUpdaterState";
import { normalizeQuery } from "@/pages/configuration/components/SettingsSection";

type VersionInfo = BakabaseServiceModelsViewAppVersionCheckViewModel;
type CheckResponse = { code: number; data?: VersionInfo; message?: string };

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  download: vi.fn(),
  danger: vi.fn(),
  patch: vi.fn(),
  source: vi.fn(),
  saveSource: vi.fn(),
  applyPatches: vi.fn(),
  localRestart: vi.fn(),
  remoteRestart: vi.fn(),
  changelog: vi.fn(),
  context: {
    mode: 0,
    known: true,
    optionsReady: true,
    serverId: "server-a",
    remote: false,
    pure: false,
    localRestarting: false,
    remoteRestarting: false,
    remoteTimedOut: false,
    enablePreReleaseChannel: false,
  },
}));

vi.mock("@/sdk/BApi", () => ({
  default: {
    updater: {
      getNewAppVersion: mocks.check,
      startUpdatingApp: mocks.download,
      getAppUpdateSource: mocks.source,
      setAppUpdateSource: mocks.saveSource,
    },
    options: { patchAppOptions: mocks.patch },
  },
}));
vi.mock("@/stores/options", () => ({
  useAppOptionsStore: (selector: (state: unknown) => unknown) =>
    selector({
      initialized: mocks.context.optionsReady,
      data: { enablePreReleaseChannel: mocks.context.enablePreReleaseChannel },
    }),
}));
vi.mock("@/stores/remoteAccess", () => ({
  useRemoteAccessStore: (select: (state: unknown) => unknown) =>
    select({
      context: mocks.context.known ? "known" : "asking",
      serverId: mocks.context.serverId,
      clientMode: mocks.context.mode,
      isLocal: !mocks.context.remote,
    }),
  useIsPureClient: () => mocks.context.pure,
  useIsRemoteClient: () => mocks.context.remote,
}));
vi.mock("@/components/UpdateRestart", () => ({
  useUpdateRestart: () => ({
    restarting: mocks.context.localRestarting,
    restart: mocks.localRestart,
  }),
  useRemoteServerUpdateRestart: () => ({
    restarting: mocks.context.remoteRestarting,
    timedOut: mocks.context.remoteTimedOut,
    restart: mocks.remoteRestart,
  }),
}));
vi.mock("../IdentityRecoveryLink", () => ({ default: () => null }));
vi.mock("../Import", () => ({ default: () => null }));
vi.mock("../Relocation", () => ({
  RelocationButton: () => <button>relocate data</button>,
  RelocationRestartGate: () => null,
}));
vi.mock("../LegacyNotice", () => ({ LegacyAppDataNoticeBanner: () => null }));
vi.mock("@/components/FilePathValue", () => ({ default: () => null }));
vi.mock("@/components/ExternalLink", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/components/Changelog", () => ({
  useChangelogModal: () => mocks.changelog,
  ChangelogButton: ({ version, from }: { version?: string; from?: string }) => (
    <button aria-label={`notes ${version}`} onClick={() => mocks.changelog({ version, from })}>
      notes
    </button>
  ),
}));
vi.mock("@/components/bakaui", async () => ({
  toast: { danger: mocks.danger },
  Button: ({
    children,
    onPress,
    isDisabled,
    isLoading,
    variant,
    isIconOnly,
    "aria-label": label,
    type = "button",
  }: {
    type?: "button" | "submit";
    children: ReactNode;
    onPress?: () => void;
    isDisabled?: boolean;
    isLoading?: boolean;
    variant?: string;
    isIconOnly?: boolean;
    "aria-label"?: string;
  }) => (
    <button
      aria-label={label}
      data-icon-only={isIconOnly}
      data-loading={isLoading}
      data-variant={variant}
      disabled={isDisabled}
      type={type}
      onClick={onPress}
    >
      {children}
    </button>
  ),
  Input: (await vi.importActual<typeof InputComponent>("@/components/bakaui/components/Input"))
    .Input,
  Chip: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  Snippet: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  Divider: () => <hr />,
  Spinner: () => <span aria-hidden>spinner</span>,
  Tooltip: ({ children, content }: { children: ReactNode; content: string }) => (
    <span title={content}>{children}</span>
  ),
  Popover: ({ trigger, children }: { trigger: ReactNode; children: ReactNode }) => (
    <div>
      {trigger}
      {children}
    </div>
  ),
  Progress: ({
    value,
    isIndeterminate,
    "aria-label": label,
  }: {
    value?: number;
    isIndeterminate?: boolean;
    "aria-label": string;
  }) => (
    <progress aria-label={label} data-indeterminate={isIndeterminate} max={100} value={value} />
  ),
  Switch: ({
    children,
    isSelected,
    isDisabled,
    onValueChange,
    "aria-label": label,
  }: {
    children: ReactNode;
    isSelected?: boolean;
    isDisabled?: boolean;
    onValueChange: (checked: boolean) => void;
    "aria-label": string;
  }) => (
    <label>
      <input
        aria-label={label}
        checked={isSelected}
        disabled={isDisabled}
        role="switch"
        type="checkbox"
        onChange={(event) => onValueChange(event.target.checked)}
      />
      {children}
    </label>
  ),
}));

const key = (suffix: string) => `configuration.appInfo.${suffix}`;
const checkButton = () => screen.getByRole("button", { name: key("checkForUpdates") });
const versionInfo = (overrides: Partial<VersionInfo> = {}): VersionInfo => ({
  version: "2.4.1",
  runningVersion: "2.4.0",
  installedVersion: "2.4.0",
  installers: [],
  channelBehindInstalled: false,
  updateCheckUnavailable: false,
  manualUpdateOnly: false,
  ...overrides,
});
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
};
const Location = () => <output aria-label="route">{useLocation().pathname}</output>;
const fixture = (query = "") => (
  <MemoryRouter>
    <AppInfo
      appInfo={{ coreVersion: "2.4.0" }}
      applyPatches={mocks.applyPatches}
      query={normalizeQuery(query)}
    />
    <Location />
  </MemoryRouter>
);

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  invalidateVersionCheck();
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 BakabaseDesktop/1.0");
  mocks.check.mockResolvedValue({ code: 0, data: versionInfo() });
  mocks.source.mockResolvedValue({ code: 0, data: { supported: false } });
  mocks.download.mockResolvedValue({ code: 0 });
  mocks.applyPatches.mockImplementation((_api, _patches, success) => success?.({ code: 0 }));
  Object.assign(mocks.context, {
    mode: 0,
    known: true,
    optionsReady: true,
    serverId: "server-a",
    remote: false,
    pure: false,
    localRestarting: false,
    remoteRestarting: false,
    remoteTimedOut: false,
    enablePreReleaseChannel: false,
  });
  useAppUpdaterStateStore.setState({
    status: undefined,
    percentage: undefined,
    error: undefined,
    sourceRevision: 0,
    changingSource: false,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("configuration app versions", () => {
  it("combines current and target versions with accessible icon actions and secondary tools", async () => {
    mocks.check.mockResolvedValue({
      code: 0,
      data: versionInfo({
        installers: [
          { url: "https://example.com/installer", name: "Installer", osArchitecture: 1 },
        ],
      }),
    });
    render(fixture());

    expect(await screen.findByText(key("updateAvailable"))).toBeVisible();
    expect(screen.getByText(key("coreVersion"))).toBeVisible();
    expect(screen.queryByText(key("latestVersion"))).not.toBeInTheDocument();
    expect(screen.getByText("2.4.0")).toBeVisible();
    expect(screen.getByText("2.4.1")).toBeVisible();
    const download = screen.getByRole("button", { name: key("upgradeToVersion") });

    expect(download).toHaveAttribute("data-icon-only", "true");
    expect(download).not.toHaveTextContent(key("clickToAutoUpdate"));
    expect(checkButton()).toHaveAttribute("data-icon-only", "true");
    expect(screen.getByRole("button", { name: key("viewAllChangelogs") })).toHaveAttribute(
      "data-icon-only",
      "true",
    );
    expect(screen.getByRole("button", { name: key("autoUpdateFails") })).toBeVisible();
    expect(screen.getByRole("link", { name: "Installer" })).toHaveAttribute(
      "href",
      "https://example.com/installer",
    );
    expect(screen.getByRole("switch", { name: key("preReleaseChannel") })).not.toBeChecked();
    expect(mocks.download).not.toHaveBeenCalled();
    fireEvent.click(download);
    expect(mocks.download).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: key("viewAllChangelogs") }));
    expect(screen.getByLabelText("route")).toHaveTextContent("/changelog");
  });

  it("checks explicitly, disables repeated checks and never claims up to date before a result", async () => {
    const initial = deferred<CheckResponse>();

    mocks.check.mockReturnValueOnce(initial.promise);
    render(fixture());
    expect(checkButton()).toBeDisabled();
    expect(checkButton()).toHaveAttribute("data-loading", "true");
    expect(screen.queryByText(key("upToDate"))).not.toBeInTheDocument();
    fireEvent.click(checkButton());
    expect(mocks.check).toHaveBeenCalledOnce();
    await act(async () => initial.resolve({ code: 0, data: versionInfo({ version: undefined }) }));
    expect(screen.getByText(key("upToDate"))).toBeVisible();
    const next = deferred<CheckResponse>();

    mocks.check.mockReturnValueOnce(next.promise);
    fireEvent.click(checkButton());
    fireEvent.click(checkButton());
    expect(mocks.check).toHaveBeenCalledTimes(2);
    expect(checkButton()).toBeDisabled();
    await act(async () => next.resolve({ code: 0, data: versionInfo() }));
    expect(screen.getByText(key("updateAvailable"))).toBeVisible();
  });

  it.each(["reject", "code", "missing data"])(
    "offers a check retry after %s without a false green status",
    async (failure) => {
      if (failure === "reject") mocks.check.mockRejectedValueOnce(new Error("offline"));
      else
        mocks.check.mockResolvedValueOnce(
          failure === "code" ? { code: 1, message: "offline" } : { code: 0 },
        );
      useAppUpdaterStateStore.setState({ status: UpdaterStatus.UpToDate });
      render(fixture());
      await waitFor(() => expect(checkButton()).not.toBeDisabled());
      expect(screen.getByText(key("failedToGetLatestVersion"))).toBeVisible();
      expect(screen.queryByText(key("upToDate"))).not.toBeInTheDocument();
      expect(checkButton()).not.toBeDisabled();
      expect(checkButton().parentElement).toHaveAttribute("title", key("clickToRetry"));
      fireEvent.click(checkButton());
      expect(await screen.findByText(key("updateAvailable"))).toBeVisible();
      expect(mocks.check).toHaveBeenCalledTimes(2);
    },
  );

  it.each(["reject", "code"])("shows safe network advice for a %s check error", async (mode) => {
    const message = "Connection refused at private.lan:8443";

    if (mode === "code") mocks.check.mockResolvedValueOnce({ code: 400, message });
    else mocks.check.mockRejectedValueOnce(new Error(message));
    render(fixture());
    expect(await screen.findByRole("alert")).toHaveTextContent("appUpdate.error.connectivity");
    expect(document.body.innerHTML).not.toContain("private.lan");
    expect(mocks.check).toHaveBeenCalledWith({ showErrorToast: false });
  });

  it.each([true, false])(
    "keeps download details private in the panel and collapsed=%s sidebar",
    async (collapsed) => {
      useAppUpdaterStateStore.setState({
        status: UpdaterStatus.Failed,
        error: "The certificate has expired on https://private.lan/feed",
      });
      render(
        <>
          {fixture()}
          <AppUpdateBanner collapsed={collapsed} />
        </>,
      );
      expect(await screen.findByRole("alert")).toHaveTextContent("appUpdate.error.certificate");
      const retry = await screen.findByRole("button", { name: "appUpdate.clickToRetry" });

      expect(retry.parentElement).toHaveAttribute(
        "title",
        expect.stringContaining("appUpdate.error.certificate"),
      );
      expect(document.body.innerHTML).not.toContain("private.lan");
      expect(mocks.check).toHaveBeenCalledWith({ showErrorToast: false });
    },
  );

  it.each(["manual", "automatic", "sidebar retry"])(
    "uses a safe notification for a %s download failure",
    async (mode) => {
      const message = "Connection refused at http://private.lan/feeds";

      if (mode === "automatic") mocks.download.mockRejectedValueOnce({ error: { message } });
      else mocks.download.mockResolvedValueOnce({ code: 400, message });
      if (mode === "manual") {
        render(fixture());
        fireEvent.click(await screen.findByRole("button", { name: key("upgradeToVersion") }));
      } else {
        if (mode === "sidebar retry")
          useAppUpdaterStateStore.setState({ status: UpdaterStatus.Failed });
        render(<AppUpdateBanner collapsed={false} />);
        if (mode === "sidebar retry")
          fireEvent.click(await screen.findByRole("button", { name: "appUpdate.clickToRetry" }));
      }
      await waitFor(() =>
        expect(mocks.danger).toHaveBeenCalledWith({
          title: key("failedToUpdateApp"),
          description: "appUpdate.error.connectivity",
        }),
      );
      expect(mocks.download).toHaveBeenCalledWith({ showErrorToast: false });
    },
  );

  it("uses a concrete new version despite an old up-to-date singleton status", async () => {
    useAppUpdaterStateStore.setState({ status: UpdaterStatus.UpToDate });
    render(fixture());
    expect(await screen.findByText(key("updateAvailable"))).toBeVisible();
    expect(screen.queryByText(key("upToDate"))).not.toBeInTheDocument();
  });

  it("retries checking when the backend publishes Failed and returns no version after a check error", async () => {
    mocks.check.mockImplementationOnce(async () => {
      useAppUpdaterStateStore.setState({ status: UpdaterStatus.Failed, error: "offline" });

      return { code: 0 };
    });
    render(fixture());
    expect(await screen.findByText(key("failedToGetLatestVersion"))).toBeVisible();
    expect(screen.queryByText(key("failedToUpdateApp"))).not.toBeInTheDocument();
    expect(screen.queryByText(key("upToDate"))).not.toBeInTheDocument();
    expect(checkButton()).not.toBeDisabled();
    expect(checkButton().parentElement).toHaveAttribute("title", key("clickToRetry"));
    fireEvent.click(checkButton());
    await waitFor(() => expect(mocks.check).toHaveBeenCalledTimes(2));
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it("keeps a download retry after a successful recheck but offers a check retry when that check fails", async () => {
    useAppUpdaterStateStore.setState({ status: UpdaterStatus.Failed, error: "download failed" });
    render(fixture());
    expect(await screen.findByText(key("failedToUpdateApp"))).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: key("clickToRetry") }));
    expect(mocks.download).toHaveBeenCalledOnce();
    const next = deferred<CheckResponse>();

    mocks.check.mockReturnValueOnce(next.promise);
    fireEvent.click(checkButton());
    expect(screen.queryByText(key("failedToUpdateApp"))).not.toBeInTheDocument();
    await act(async () =>
      next.reject(new Error("Could not download from https://private.lan/feed")),
    );
    expect(screen.getByText(key("failedToGetLatestVersion"))).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("appUpdate.error.unknown");
    expect(document.body.innerHTML).not.toContain("private.lan");
    fireEvent.click(checkButton());
    expect(await screen.findByText(key("failedToUpdateApp"))).toBeVisible();
    expect(mocks.download).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: key("clickToRetry") }));
    expect(mocks.download).toHaveBeenCalledTimes(2);
  });

  it.each([undefined, UpdaterStatus.UpToDate, UpdaterStatus.Unavailable])(
    "honors unavailable installation metadata with singleton status %s",
    async (status) => {
      useAppUpdaterStateStore.setState({ status });
      mocks.check.mockResolvedValueOnce({
        code: 0,
        data: versionInfo({ version: undefined, updateCheckUnavailable: true }),
      });
      render(fixture());
      expect(await screen.findByText(key("updateCheckUnavailable"))).toBeVisible();
      expect(screen.queryByText(key("upToDate"))).not.toBeInTheDocument();
    },
  );

  it("shows manual-update guidance and changelog without auto-download for standalone servers", async () => {
    mocks.check.mockResolvedValueOnce({
      code: 0,
      data: versionInfo({ manualUpdateOnly: true }),
    });
    render(fixture());
    expect(await screen.findByText(key("updateAvailable"))).toBeVisible();
    expect(screen.getByText("2.4.1")).toBeVisible();
    expect(screen.getByText(key("manualUpdateHint"))).toBeVisible();
    expect(screen.queryByRole("button", { name: key("upgradeToVersion") })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "notes 2.4.1" }));
    expect(mocks.changelog).toHaveBeenCalledWith({ version: "2.4.1", from: "2.4.0" });
  });

  it("keeps channel and installed-version warnings and the changelog's installed lower bound", async () => {
    mocks.check.mockResolvedValueOnce({
      code: 0,
      data: versionInfo({ runningVersion: "2.4.0-dev", installedVersion: "2.3.9" }),
    });
    render(fixture());
    expect(await screen.findByText(key("runningVersionMismatch"))).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "notes 2.4.1" }));
    expect(mocks.changelog).toHaveBeenCalledWith({ version: "2.4.1", from: "2.3.9" });
    fireEvent.click(screen.getByRole("button", { name: "notes 2.4.0" }));
    expect(mocks.changelog).toHaveBeenCalledWith({ version: "2.4.0", from: undefined });
    mocks.check.mockResolvedValueOnce({
      code: 0,
      data: versionInfo({ version: undefined, channelBehindInstalled: true }),
    });
    fireEvent.click(checkButton());
    expect(await screen.findByText(key("channelBehind"))).toBeVisible();
    expect(screen.queryByText(key("upToDate"))).not.toBeInTheDocument();
  });

  it("falls back to the running version for update notes when the installed lower bound is absent", async () => {
    mocks.check.mockResolvedValueOnce({
      code: 0,
      data: versionInfo({ installedVersion: undefined }),
    });
    render(fixture());
    await screen.findByText(key("updateAvailable"));
    fireEvent.click(screen.getByRole("button", { name: "notes 2.4.1" }));
    expect(mocks.changelog).toHaveBeenCalledWith({ version: "2.4.1", from: "2.4.0" });
  });

  it.each([UpdaterStatus.Running, UpdaterStatus.PendingRestart])(
    "preserves active updater state %s throughout a new check",
    async (status) => {
      useAppUpdaterStateStore.setState({ status, percentage: 37, error: "download failed" });
      render(fixture());
      await waitFor(() => expect(checkButton()).not.toBeDisabled());
      const next = deferred<CheckResponse>();

      mocks.check.mockReturnValueOnce(next.promise);
      fireEvent.click(checkButton());
      expect(checkButton()).toBeDisabled();
      if (status === UpdaterStatus.Running) {
        expect(screen.getByRole("progressbar")).toHaveAttribute("value", "37");
        expect(screen.getByText(key("downloading"))).toBeVisible();
      } else if (status === UpdaterStatus.PendingRestart) {
        expect(screen.getByRole("button", { name: key("restartToUpdate") })).not.toBeDisabled();
        expect(screen.getByText(key("readyToRestart"))).toBeVisible();
      }
      await act(async () => next.reject(new Error("check failed")));
      expect(screen.queryByText(key("upToDate"))).not.toBeInTheDocument();
    },
  );

  it.each([false, true])("uses only the correct restart callback for remote=%s", async (remote) => {
    mocks.context.remote = remote;
    useAppUpdaterStateStore.setState({ status: UpdaterStatus.PendingRestart });
    render(fixture());
    await waitFor(() => expect(checkButton()).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: key("restartToUpdate") }));
    expect(remote ? mocks.remoteRestart : mocks.localRestart).toHaveBeenCalledOnce();
    expect(remote ? mocks.localRestart : mocks.remoteRestart).not.toHaveBeenCalled();
  });

  it("shows remote restart progress, blocks repeated restart and preserves timeout guidance", async () => {
    mocks.context.remote = true;
    mocks.context.remoteRestarting = true;
    useAppUpdaterStateStore.setState({ status: UpdaterStatus.PendingRestart });
    const view = render(fixture());

    await screen.findByText("appUpdate.serverRestarting");
    expect(screen.getByRole("button", { name: key("restartToUpdate") })).toBeDisabled();
    mocks.context.remoteRestarting = false;
    mocks.context.remoteTimedOut = true;
    view.rerender(fixture());
    expect(screen.getByText("appUpdate.serverRestartUnconfirmed")).toBeVisible();
    expect(screen.getByRole("button", { name: key("restartToUpdate") })).not.toBeDisabled();
  });

  it.each(["beta", "receive beta updates", "pre-release", "接收测试版更新", "测试", "渠道"])(
    "finds only the beta preference when searching %s",
    async (query) => {
      mocks.source.mockResolvedValueOnce(sourceInfo());
      render(fixture(query));
      expect(await screen.findByRole("switch", { name: key("preReleaseChannel") })).toBeEnabled();
      await waitFor(() => expect(mocks.source).toHaveBeenCalledOnce());
      expect(screen.queryByText(key("coreVersion"))).toBeNull();
      expect(screen.queryByText(feedKey("label"))).toBeNull();
    },
  );

  it("uses the saved beta preference and checks for updates only once the change is accepted", async () => {
    mocks.context.enablePreReleaseChannel = true;
    mocks.applyPatches.mockImplementationOnce(() => {});
    render(fixture());
    await screen.findByText(key("updateAvailable"));
    const toggle = screen.getByRole("switch", { name: key("preReleaseChannel") });

    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(mocks.applyPatches).toHaveBeenCalledWith(
      mocks.patch,
      { enablePreReleaseChannel: false },
      expect.any(Function),
    );
    expect(mocks.check).toHaveBeenCalledTimes(1);
    expect(mocks.saveSource).not.toHaveBeenCalled();
  });

  it.each([
    {
      status: UpdaterStatus.Running,
      localRestarting: false,
      remoteRestarting: false,
      changingSource: false,
    },
    {
      status: UpdaterStatus.PendingRestart,
      localRestarting: true,
      remoteRestarting: false,
      changingSource: false,
    },
    {
      status: UpdaterStatus.PendingRestart,
      localRestarting: false,
      remoteRestarting: true,
      changingSource: false,
    },
    {
      status: UpdaterStatus.Idle,
      localRestarting: false,
      remoteRestarting: false,
      changingSource: true,
    },
  ])(
    "disables the beta preference while an update, restart, or source change is in progress",
    async ({ status, localRestarting, remoteRestarting, changingSource }) => {
      Object.assign(mocks.context, { localRestarting, remoteRestarting, remote: remoteRestarting });
      useAppUpdaterStateStore.setState({ status, changingSource });
      render(fixture("beta"));
      const toggle = await screen.findByRole("switch", { name: key("preReleaseChannel") });

      expect(toggle).toBeDisabled();
      await userEvent.click(toggle);
      expect(mocks.applyPatches).not.toHaveBeenCalled();
    },
  );

  it("rechecks after saving the channel and ignores an older response for the previous channel", async () => {
    const older = deferred<CheckResponse>();
    const newer = deferred<CheckResponse>();

    mocks.check.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    render(fixture());
    fireEvent.click(screen.getByRole("switch", { name: key("preReleaseChannel") }));
    expect(mocks.applyPatches).toHaveBeenCalledWith(
      mocks.patch,
      { enablePreReleaseChannel: true },
      expect.any(Function),
    );
    expect(mocks.check).toHaveBeenCalledTimes(2);
    await act(async () =>
      newer.resolve({ code: 0, data: versionInfo({ version: "2.5.0-beta.1" }) }),
    );
    expect(screen.getByText("2.5.0-beta.1")).toBeVisible();
    await act(async () => older.resolve({ code: 0, data: versionInfo({ version: "2.4.1" }) }));
    expect(screen.queryByText("2.4.1")).not.toBeInTheDocument();
    expect(screen.getByText("2.5.0-beta.1")).toBeVisible();
    expect(checkButton()).not.toBeDisabled();
  });

  it.each(["latest", "最新", "upgrade", "应用更新", "App updates"])(
    "finds the update tools using %s",
    async (query) => {
      render(fixture(query));
      expect(await screen.findByText(key("updateAvailable"))).toBeVisible();
      expect(screen.queryByText(key("latestVersion"))).not.toBeInTheDocument();
      expect(screen.getByText(key("coreVersion"))).toBeVisible();
      expect(screen.getByText("2.4.0")).toBeVisible();
    },
  );

  it.each(["core", "核心", "current", "当前"])(
    "keeps the current version searchable using %s",
    async (query) => {
      render(fixture(query));
      expect(screen.getByText("2.4.0")).toBeVisible();
      expect(screen.queryByText(key("latestVersion"))).not.toBeInTheDocument();
      await act(async () => {});
    },
  );
});

const feedKey = (part: string) => "configuration.updateSource." + part;
const sourceInfo = (hasCustomSource = false, environmentOverride = false) => ({
  code: 0,
  data: { supported: true, hasCustomSource, environmentOverride },
});

describe("desktop update sources", () => {
  it("shows the source in a separate settings row and keeps saved addresses out of the editor", async () => {
    const entered = "http://nas.local:8080/releases";
    const official = "https://official.example/releases/";
    const initial = sourceInfo();

    // Even older hosts that return addresses should never have them echoed in the page.
    mocks.source
      .mockResolvedValueOnce({ ...initial, data: { ...initial.data, effectiveBaseUrl: official } })
      .mockResolvedValueOnce(sourceInfo(true))
      .mockResolvedValueOnce(initial);
    mocks.saveSource.mockResolvedValueOnce(sourceInfo(true)).mockResolvedValueOnce(initial);
    const pending = deferred<CheckResponse>();

    mocks.check.mockReturnValueOnce(pending.promise);
    const view = render(fixture(""));

    const sourceLabel = await screen.findByText(feedKey("label"));
    const versionLabel = screen.getByText(key("coreVersion"));
    const sourceRow = sourceLabel.closest(".grid");

    expect(sourceRow).toBeTruthy();
    const betaRow = screen.getByText(key("preReleaseChannel")).closest(".grid");

    expect(betaRow).toContainElement(
      screen.getByRole("switch", { name: key("preReleaseChannel") }),
    );
    expect(betaRow).not.toBe(versionLabel.closest(".grid"));
    expect(sourceRow).not.toBe(versionLabel.closest(".grid"));
    expect(sourceRow).not.toBe(betaRow);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(sourceRow).toContainElement(screen.getByText(feedKey("official")));
    expect(view.container.innerHTML).not.toContain(official);
    fireEvent.click(screen.getByRole("button", { name: feedKey("change") }));
    const input = screen.getByRole("textbox", { name: feedKey("address") });

    expect(input).toHaveValue("");
    expect(screen.getByRole("note")).toHaveTextContent(feedKey("trustWarning"));
    expect(input).toHaveAccessibleDescription(expect.stringContaining(feedKey("recoveryHelp")));
    expect(input).not.toHaveAttribute("placeholder", expect.stringMatching(/https?:/i));
    fireEvent.change(input, { target: { value: entered } });
    fireEvent.click(screen.getByRole("button", { name: "common.action.save" }));
    await screen.findByText(feedKey("custom"));
    expect(screen.queryByRole("note")).toBeNull();
    expect(view.container.innerHTML).not.toContain(entered);
    expect(mocks.saveSource).toHaveBeenCalledWith({ baseUrl: entered }, expect.anything());
    expect(mocks.check).toHaveBeenCalledTimes(2);
    await act(async () =>
      pending.resolve({ code: 0, data: versionInfo({ version: "9.9.9-old" }) }),
    );
    expect(screen.queryByText("9.9.9-old")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: feedKey("change") }));
    expect(screen.getByRole("textbox", { name: feedKey("address") })).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "common.action.cancel" }));
    expect(screen.queryByRole("note")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: feedKey("reset") }));
    await screen.findByText(feedKey("official"));
    expect(screen.queryByRole("button", { name: feedKey("reset") })).toBeNull();
    expect(mocks.saveSource).toHaveBeenLastCalledWith({ baseUrl: "" }, expect.anything());
    expect(mocks.check).toHaveBeenCalledTimes(3);
  });

  it.each([
    "桌面更新源",
    "更改更新源",
    "恢复官方更新源",
    "desktop update source",
    "change source",
    "restore official source",
  ])("searches the independent source row by its full label or action (%s)", async (query) => {
    mocks.source.mockResolvedValueOnce(sourceInfo());
    render(fixture(query));
    expect(await screen.findByText(feedKey("label"))).toBeVisible();
    expect(screen.queryByText(key("coreVersion"))).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("omits the whole row when the local host reports the setting unsupported", async () => {
    render(fixture(""));
    await screen.findByText(key("updateAvailable"));
    expect(mocks.source).toHaveBeenCalledOnce();
    expect(screen.queryByText(feedKey("label"))).toBeNull();
  });

  it("submits a reset only once while the source change is pending", async () => {
    const pending = deferred<ReturnType<typeof sourceInfo>>();

    mocks.source.mockResolvedValueOnce(sourceInfo(true)).mockResolvedValueOnce(sourceInfo());
    mocks.saveSource.mockReturnValueOnce(pending.promise);
    render(fixture("feed"));
    const reset = await screen.findByRole("button", { name: feedKey("reset") });

    fireEvent.click(reset);
    expect(reset).toBeDisabled();
    fireEvent.click(reset);
    expect(mocks.saveSource).toHaveBeenCalledOnce();
    await act(async () => pending.resolve(sourceInfo()));
    expect(await screen.findByText(feedKey("official"))).toBeVisible();
  });

  it("offers a retry without exposing URLs from failed reads", async () => {
    mocks.source
      .mockRejectedValueOnce(new Error("https://mirror.example/private"))
      .mockResolvedValueOnce(sourceInfo());
    render(fixture("feed"));
    const alert = await screen.findByRole("alert");

    expect(alert).toHaveTextContent(feedKey("loadFailed"));
    expect(alert).not.toHaveTextContent("https://");
    fireEvent.click(screen.getByRole("button", { name: "common.action.retry" }));
    expect(await screen.findByText(feedKey("official"))).toBeVisible();
  });

  it("allows replacing a staged update, and locks editing during download or restart", async () => {
    mocks.source.mockResolvedValueOnce(sourceInfo());
    useAppUpdaterStateStore.setState({ status: UpdaterStatus.PendingRestart });
    const view = render(fixture("feed"));
    const change = await screen.findByRole("button", { name: feedKey("change") });

    expect(change).toBeEnabled();
    expect(screen.getByText(feedKey("pendingRestart"))).toBeVisible();
    mocks.context.localRestarting = true;
    view.rerender(fixture("feed"));
    expect(change).toBeDisabled();
    mocks.context.localRestarting = false;
    act(() => useAppUpdaterStateStore.setState({ status: UpdaterStatus.Running }));
    expect(change).toBeDisabled();
  });

  it("checks the new source in the sidebar, retries automatic download there and ignores stale version results", async () => {
    const previousCheck = deferred<CheckResponse>();
    const latestCheck = deferred<CheckResponse>();

    mocks.check
      .mockResolvedValueOnce({ code: 0, data: versionInfo({ version: "2.4.1" }) })
      .mockReturnValueOnce(previousCheck.promise)
      .mockReturnValueOnce(latestCheck.promise);
    mocks.saveSource.mockResolvedValue(sourceInfo(true));
    render(<AppUpdateBanner collapsed={false} />);
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(1));
    const saveSource = useAppUpdaterStateStore.getState().saveSource;

    await act(() => saveSource("https://mirror.example.org/").then(() => {}));
    expect(screen.queryByRole("button", { name: "changelog.view" })).toBeNull();
    await act(() => saveSource("https://other.example.org/").then(() => {}));
    await act(async () =>
      latestCheck.resolve({ code: 0, data: versionInfo({ version: "2.5.0" }) }),
    );
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(2));
    await act(async () =>
      previousCheck.resolve({ code: 0, data: versionInfo({ version: "9.9.9-old" }) }),
    );
    expect(screen.queryByText(/9\.9\.9-old/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "changelog.view" }));
    expect(mocks.changelog).toHaveBeenCalledWith("2.5.0", expect.anything());
    expect(mocks.check).toHaveBeenCalledTimes(3);
  });

  it("keeps a rejected URL editable and the active source intact", async () => {
    mocks.source.mockResolvedValueOnce(sourceInfo());
    mocks.saveSource.mockRejectedValueOnce(
      new Error("Invalid directory: https://private.example/internal"),
    );
    render(fixture("feed"));
    fireEvent.click(await screen.findByRole("button", { name: feedKey("change") }));
    const input = screen.getByRole("textbox", { name: feedKey("address") });

    fireEvent.change(input, { target: { value: "https://example.org/path?token=hidden" } });
    fireEvent.click(screen.getByRole("button", { name: "common.action.save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(feedKey("saveFailed"));
    expect(input).toHaveValue("https://example.org/path?token=hidden");
    expect(mocks.check).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "common.action.cancel" }));
    expect(screen.getByText(feedKey("official"))).toBeVisible();
    expect(screen.queryByText(/https:\/\/private\.example/)).toBeNull();
  });

  it("displays an operator override without controls to save or reset it", async () => {
    mocks.source.mockResolvedValueOnce(sourceInfo(true, true));
    render(fixture("feed"));
    expect(await screen.findByText(feedKey("environment"))).toBeVisible();
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByRole("button", { name: feedKey("change") })).toBeNull();
    expect(screen.queryByRole("button", { name: feedKey("reset") })).toBeNull();
  });

  it.each([
    ["en", enConfiguration, "root directory", /check for or download updates/i],
    ["cn", cnConfiguration, "根目录", /检查或下载更新/],
  ] as const)(
    "explains the feed directory and official recovery action in %s",
    async (language, resources, directory, recovery) => {
      const i18n = createInstance();

      await i18n.init({
        lng: language,
        keySeparator: false,
        resources: { [language]: { translation: resources } },
      });
      vi.spyOn(ReactI18next, "useTranslation").mockReturnValue(
        Object.assign([i18n.t, i18n, true] as [typeof i18n.t, typeof i18n, boolean], {
          t: i18n.t,
          i18n,
          ready: true,
        }),
      );
      mocks.source.mockResolvedValueOnce(sourceInfo());
      render(fixture("feed"));
      fireEvent.click(
        await screen.findByRole("button", { name: resources["configuration.updateSource.change"] }),
      );
      const note = screen.getByRole("note");

      expect(note).toHaveTextContent(directory);
      expect(note).toHaveTextContent(recovery);
      expect(note).toHaveTextContent(resources["configuration.updateSource.reset"]);
      expect(note).not.toHaveTextContent(/https?:\/\//i);
    },
  );

  it("hides the desktop source from an ordinary browser on the same local server and keeps its beta preference", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 Chrome/120.0 Safari/537.36",
    );
    mocks.source.mockResolvedValue(sourceInfo());
    render(fixture());
    await screen.findByText(key("updateAvailable"));
    expect(mocks.source).not.toHaveBeenCalled();
    expect(screen.queryByText(feedKey("label"))).toBeNull();
    expect(screen.getByRole("switch", { name: key("preReleaseChannel") })).toBeEnabled();
  });

  it.each([
    { mode: 1, remote: false, known: true },
    { mode: 2, remote: true, known: true },
    { mode: 0, remote: false, known: false },
  ])(
    "does not fetch local update settings outside a confirmed desktop context",
    async (context) => {
      Object.assign(mocks.context, context);
      render(fixture(""));
      await screen.findByText(key("updateAvailable"));
      expect(mocks.source).not.toHaveBeenCalled();
      expect(screen.queryByText(feedKey("label"))).toBeNull();
      expect(screen.getByRole("switch", { name: key("preReleaseChannel") })).toBeEnabled();
    },
  );
});

describe("automatic update schedule", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    invalidateVersionCheck();
  });

  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const interval = 5 * 60 * 1000;
  const banner = <AppUpdateBanner collapsed={false} />;

  it("waits for host and settings, and checks again only for a different server or channel", async () => {
    mocks.context.known = false;
    mocks.context.optionsReady = false;
    mocks.check.mockResolvedValue({ code: 0, data: versionInfo({ version: undefined }) });
    const view = render(<AppUpdateBanner collapsed={false} />);

    await advance(0);
    expect(mocks.check).not.toHaveBeenCalled();
    mocks.context.known = true;
    view.rerender(<AppUpdateBanner collapsed={false} />);
    expect(mocks.check).not.toHaveBeenCalled();
    mocks.context.optionsReady = true;
    view.rerender(<AppUpdateBanner collapsed={false} />);
    await advance(0);
    expect(mocks.check).toHaveBeenCalledOnce();
    mocks.context.serverId = "server-b";
    view.rerender(<AppUpdateBanner collapsed />);
    await advance(0);
    expect(mocks.check).toHaveBeenCalledTimes(2);
    mocks.context.enablePreReleaseChannel = true;
    view.rerender(<AppUpdateBanner collapsed />);
    await advance(0);
    expect(mocks.check).toHaveBeenCalledTimes(3);
  });

  it("does not automatically download a failed offer twice, but accepts a later version", async () => {
    render(banner);
    await advance(0);
    expect(mocks.download).toHaveBeenCalledOnce();
    act(() => useAppUpdaterStateStore.setState({ status: UpdaterStatus.Failed }));
    await advance(interval);
    act(() => useAppUpdaterStateStore.setState({ status: UpdaterStatus.Idle }));
    await advance(0);
    expect(mocks.download).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "appUpdate.clickToRetry" })).toBeVisible();
    expect(screen.queryByText(/appUpdate.downloading/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "appUpdate.dismiss" }));
    await advance(interval);
    expect(screen.queryByRole("button", { name: "appUpdate.clickToRetry" })).toBeNull();
    expect(screen.queryByText(/appUpdate.downloading/)).toBeNull();
    mocks.check.mockResolvedValue({ code: 0, data: versionInfo({ version: "2.4.2" }) });
    await advance(interval);
    expect(mocks.download).toHaveBeenCalledTimes(2);
  });

  it.each([UpdaterStatus.Running, UpdaterStatus.PendingRestart])(
    "retains the active version on reload after the cooldown with status %s",
    async (status) => {
      const view = render(banner);

      await advance(0);
      view.unmount();
      const key = "bakabase.version-check.v1";
      const stored = localStorage.getItem(key)!;

      invalidateVersionCheck();
      localStorage.setItem(key, stored);
      await advance(interval * 2);
      useAppUpdaterStateStore.setState({ status });
      render(banner);
      await advance(0);
      fireEvent.click(screen.getByRole("button", { name: "changelog.view" }));
      expect(mocks.changelog).toHaveBeenCalledWith("2.4.1", { from: "2.4.0" });
      expect(mocks.check).toHaveBeenCalledOnce();
      expect(mocks.download).toHaveBeenCalledOnce();
    },
  );

  it("preserves pending release notes and allows an immediate manual check within the cooldown", async () => {
    const first = render(banner);

    await advance(0);
    first.unmount();
    useAppUpdaterStateStore.setState({ status: UpdaterStatus.PendingRestart });
    render(banner);
    await advance(0);
    fireEvent.click(screen.getByRole("button", { name: "changelog.view" }));
    expect(mocks.changelog).toHaveBeenCalledWith("2.4.1", { from: "2.4.0" });
    act(() => useAppUpdaterStateStore.setState({ status: UpdaterStatus.Idle }));
    render(fixture());
    await advance(0);
    expect(mocks.check).toHaveBeenCalledOnce();
    fireEvent.click(checkButton());
    await advance(0);
    expect(mocks.check).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])(
    "shares a channel switch when its notification arrives first=%s",
    async (first) => {
      const view = render(fixture());

      await advance(0);
      const pending = deferred<CheckResponse>();

      mocks.check.mockReturnValueOnce(pending.promise);
      let accepted!: () => void;

      mocks.applyPatches.mockImplementationOnce((_api, _patches, done) => {
        accepted = done;
      });
      fireEvent.click(screen.getByRole("switch", { name: key("preReleaseChannel") }));
      const notify = () => {
        mocks.context.enablePreReleaseChannel = true;
        view.rerender(fixture());
      };

      if (first) notify();
      act(() => accepted());
      if (!first) notify();
      await act(async () =>
        pending.resolve({ code: 0, data: versionInfo({ version: "2.5.0-beta.2" }) }),
      );
      expect(mocks.check).toHaveBeenCalledTimes(2);
      expect(screen.getByText("2.5.0-beta.2")).toBeVisible();
    },
  );

  it("shares the first check with Settings and keeps the original deadline after remounting", async () => {
    mocks.check.mockResolvedValue({ code: 0, data: versionInfo({ version: undefined }) });
    const first = render(
      <>
        {fixture()}
        {banner}
      </>,
    );

    await advance(0);
    expect(mocks.check).toHaveBeenCalledOnce();
    await advance(interval - 100);
    first.unmount();
    const second = render(banner);

    await advance(99);
    expect(mocks.check).toHaveBeenCalledOnce();
    mocks.check.mockResolvedValue({ code: 0, data: versionInfo() });
    await advance(1);
    expect(mocks.check).toHaveBeenCalledTimes(2);
    expect(mocks.download).toHaveBeenCalledOnce();
    second.unmount();
    await advance(interval * 2);
    expect(mocks.check).toHaveBeenCalledTimes(2);
  });

  it("restores a check from another window without downloading again or storing private links", async () => {
    mocks.check.mockResolvedValue({
      code: 0,
      data: versionInfo({
        installers: [{ name: "Installer", url: "https://private.lan/update.exe" } as never],
      }),
    });
    const first = render(banner);

    await advance(0);
    expect(mocks.download).toHaveBeenCalledOnce();
    const key = "bakabase.version-check.v1";
    const stored = localStorage.getItem(key)!;

    expect(stored).not.toContain("private.lan");
    first.unmount();
    invalidateVersionCheck();
    localStorage.setItem(key, stored);
    render(banner);
    await advance(interval - 1);
    expect(mocks.check).toHaveBeenCalledOnce();
    expect(mocks.download).toHaveBeenCalledOnce();
  });

  it("keeps failures on the same schedule and resumes after an unavailable network", async () => {
    mocks.check.mockRejectedValueOnce(new Error("https://private.lan unavailable"));
    const first = render(banner);

    await advance(0);
    first.unmount();
    render(banner);
    await advance(interval - 1);
    expect(mocks.check).toHaveBeenCalledOnce();
    expect(localStorage.getItem("bakabase.version-check.v1")).not.toContain("private.lan");
    await advance(1);
    expect(mocks.check).toHaveBeenCalledTimes(2);
    expect(mocks.download).toHaveBeenCalledOnce();
  });

  it("does not overlap requests or check again during an update", async () => {
    const pending = deferred<CheckResponse>();

    mocks.check.mockReturnValueOnce(pending.promise);
    render(banner);
    await advance(interval * 2);
    expect(mocks.check).toHaveBeenCalledOnce();
    await act(async () => pending.resolve({ code: 0, data: versionInfo() }));
    act(() => useAppUpdaterStateStore.setState({ status: UpdaterStatus.Running }));
    await advance(interval * 2);
    act(() => useAppUpdaterStateStore.setState({ status: UpdaterStatus.PendingRestart }));
    await advance(interval);
    expect(mocks.check).toHaveBeenCalledOnce();
  });

  it("does not poll unsupported installations", async () => {
    mocks.check.mockResolvedValue({
      code: 0,
      data: versionInfo({ version: undefined, updateCheckUnavailable: true }),
    });
    render(banner);
    await advance(interval * 3);
    expect(mocks.check).toHaveBeenCalledOnce();
  });

  it("announces manual-only server updates in the sidebar without auto-downloading and supports dismissal", async () => {
    mocks.check.mockResolvedValue({
      code: 0,
      data: versionInfo({ version: "2.4.1", manualUpdateOnly: true }),
    });
    render(banner);
    await advance(0);
    expect(mocks.download).not.toHaveBeenCalled();

    const availableBtn = screen.getByRole("button", { name: "appUpdate.available" });

    expect(availableBtn).toBeVisible();
    fireEvent.click(availableBtn);
    expect(mocks.changelog).toHaveBeenCalledWith("2.4.1", { from: "2.4.0" });

    fireEvent.click(screen.getByRole("button", { name: "appUpdate.dismiss" }));
    expect(screen.queryByRole("button", { name: "appUpdate.available" })).toBeNull();

    // A later release clears the dismissal automatically.
    mocks.check.mockResolvedValue({
      code: 0,
      data: versionInfo({ version: "2.4.2", manualUpdateOnly: true }),
    });
    await advance(interval);
    expect(screen.getByRole("button", { name: "appUpdate.available" })).toBeVisible();
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it("shows a labeled what's-new button below restart in the expanded desktop sidebar", async () => {
    render(banner);
    await advance(0);
    act(() => useAppUpdaterStateStore.setState({ status: UpdaterStatus.PendingRestart }));
    const notesBtn = screen.getByRole("button", { name: "changelog.view" });

    expect(notesBtn).toHaveTextContent("appUpdate.whatsNewVersion");
    fireEvent.click(notesBtn);
    expect(mocks.changelog).toHaveBeenCalledWith("2.4.1", { from: "2.4.0" });
  });
});
