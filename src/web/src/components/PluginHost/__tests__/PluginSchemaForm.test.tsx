import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BakaUIProvider } from "@/components/bakaui-next";
import PluginSchemaForm from "@/components/PluginHost/PluginSchemaForm";
import { PluginSchemaFieldKind, type PluginFormSchema } from "@/stores/plugins";

const openExternalUrl = vi.hoisted(() => vi.fn());
const getPluginOptions = vi.hoisted(() => vi.fn());
const putPluginOptions = vi.hoisted(() => vi.fn());
const validatePluginCookie = vi.hoisted(() => vi.fn());
const invokePluginAction = vi.hoisted(() => vi.fn());

vi.mock("@/utils/openExternalUrl", () => ({ openExternalUrl }));
vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params?.account ? `${key}:${String(params.account)}` : key,
  }),
}));
vi.mock("@/sdk/BApi", () => ({
  default: {
    plugins: {
      getPluginOptions,
      putPluginOptions,
      validatePluginCookie,
      invokePluginAction,
    },
  },
}));

const sampleSchema: PluginFormSchema = {
  title: "Sample Plugin Configuration",
  fields: [
    {
      key: "mode",
      label: "Auth Mode",
      kind: PluginSchemaFieldKind.Text,
      required: true,
      defaultValueJson: '"token"',
    },
    {
      key: "apiToken",
      label: "API Token",
      kind: PluginSchemaFieldKind.Secret,
      required: true,
      visibleWhen: { field: "mode", equalsValue: "token" },
    },
    {
      key: "sessionCookie",
      label: "Session Cookie",
      kind: PluginSchemaFieldKind.CookieCapture,
      required: false,
      cookieCaptureUrl: "https://auth.example.test/login",
      visibleWhen: { field: "mode", equalsValue: "cookie" },
    },
    {
      key: "region",
      label: "Mirror Region",
      kind: PluginSchemaFieldKind.RemoteSelect,
      required: false,
      remoteOptionsAction: "listMirrors",
    },
  ],
};

describe("PluginSchemaForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getPluginOptions.mockResolvedValue({
      code: 0,
      data: { options: { mode: "token", apiToken: "sec-123" } },
    });
    putPluginOptions.mockResolvedValue({
      code: 0,
      data: { options: {} },
    });
    invokePluginAction.mockResolvedValue({
      code: 0,
      data: {
        result: [
          { value: "eu", label: "Europe" },
          { value: "ap", label: "Asia Pacific" },
        ],
      },
    });
    validatePluginCookie.mockResolvedValue({
      code: 0,
      data: { isValid: true, accountName: "alice" },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("loads options, evaluates visibleWhen rules, fetches RemoteSelect options, and saves edits", async () => {
    render(
      <BakaUIProvider locale="en" theme="dark">
        <PluginSchemaForm pluginId="acme.catalog" schema={sampleSchema} />
      </BakaUIProvider>,
    );

    const tokenInput = await screen.findByLabelText("API Token");

    expect(tokenInput).toHaveAttribute("type", "password");
    expect(screen.queryByLabelText("Session Cookie")).toBeNull();
    await waitFor(() =>
      expect(invokePluginAction).toHaveBeenCalledWith("acme.catalog", "listMirrors", {
        payload: expect.objectContaining({ mode: "token" }),
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: /plugins\.schemaForm\.secretShow/ }));
    expect(tokenInput).toHaveAttribute("type", "text");

    fireEvent.change(tokenInput, { target: { value: "sec-updated" } });
    fireEvent.click(screen.getByRole("button", { name: "plugins.schemaForm.save" }));

    await waitFor(() =>
      expect(putPluginOptions).toHaveBeenCalledWith("acme.catalog", {
        options: expect.objectContaining({ mode: "token", apiToken: "sec-updated" }),
      }),
    );
  });

  it("switches to CookieCapture via visibleWhen, validates cookie, and opens login URL", async () => {
    getPluginOptions.mockResolvedValueOnce({
      code: 0,
      data: { options: { mode: "cookie", sessionCookie: "sid=xyz" } },
    });

    render(
      <BakaUIProvider locale="en" theme="dark">
        <PluginSchemaForm pluginId="acme.catalog" schema={sampleSchema} />
      </BakaUIProvider>,
    );

    await screen.findByLabelText("Session Cookie");
    expect(screen.queryByLabelText("API Token")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "plugins.schemaForm.openLoginPage" }));
    expect(openExternalUrl).toHaveBeenCalledWith("https://auth.example.test/login");

    fireEvent.click(screen.getByRole("button", { name: "plugins.schemaForm.validateCookie" }));
    await waitFor(() =>
      expect(validatePluginCookie).toHaveBeenCalledWith("acme.catalog", { cookie: "sid=xyz" }),
    );
    expect(
      await screen.findByText("plugins.schemaForm.cookieValidAccount:alice"),
    ).toBeInTheDocument();
  });
});
