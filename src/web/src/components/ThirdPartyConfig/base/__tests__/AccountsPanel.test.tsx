import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import AccountsPanel from "../AccountsPanel";
import DownloaderOptionsConfig from "../DownloaderOptionsConfig";

import { CookieValidatorTarget, ThirdPartyId } from "@/sdk/constants";

const api = vi.hoisted(() => ({
  capture: vi.fn(),
  available: vi.fn(() => false),
}));

vi.mock("@/sdk/BApi", () => ({ default: { tool: { captureCookie: api.capture } } }));
vi.mock("@/stores/remoteAccess", () => ({
  useCookieCaptureAvailable: api.available,
  useIsPureClient: () => false,
}));
vi.mock("@/components/bakaui", () => ({ toast: { success: vi.fn(), default: vi.fn() } }));
vi.mock("../SourceDefaultDownloadPathField", () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("keeps account edits local until Save and hides sign-in on unavailable clients", async () => {
  const user = userEvent.setup();
  const save = vi.fn();

  api.available.mockReturnValue(false);
  render(
    <AccountsPanel
      accounts={[]}
      fields={[
        {
          key: "cookie",
          label: "Cookie",
          type: "textarea",
          cookieValidatorTarget: CookieValidatorTarget.BiliBili,
          cookieCaptureTarget: CookieValidatorTarget.BiliBili,
        },
      ]}
      onSave={save}
    />,
  );
  await user.click(screen.getByRole("button", { name: "resourceSource.accounts.add" }));
  expect(
    screen.queryByRole("button", { name: "resourceSource.accounts.loginToImport" }),
  ).toBeNull();
  const validate = screen.getByRole("button", { name: "common.action.validate" });

  expect(validate).toBeDisabled();
  await user.type(screen.getByRole("textbox", { name: "Cookie" }), "sample");
  expect(validate).toBeEnabled();
  expect(save).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "thirdPartyConfig.action.save" }));
  expect(save).toHaveBeenCalledWith([expect.objectContaining({ cookie: "sample" })]);
});

it.each([{ cookie: "sample", userAgent: "fixture" }, "sample"])(
  "uses the captured text in download settings and preserves other options",
  async (data) => {
    const user = userEvent.setup();
    const patch = vi.fn(async () => ({ code: 0 }));

    api.available.mockReturnValue(true);
    api.capture.mockResolvedValueOnce({ code: 0, data });
    render(
      <DownloaderOptionsConfig
        cookieCaptureTarget={CookieValidatorTarget.BiliBili}
        options={{ maxConcurrency: 2 }}
        patchApi={patch}
        thirdPartyId={ThirdPartyId.Bilibili}
      />,
    );
    await user.click(screen.getByRole("button", { name: "resourceSource.accounts.loginToImport" }));
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "thirdPartyConfig.label.cookie" })).toHaveValue(
        "sample",
      ),
    );
    expect(patch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "thirdPartyConfig.action.save" }));
    expect(patch).toHaveBeenCalledWith({ cookie: "sample", maxConcurrency: 2 });
  },
);
