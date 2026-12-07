import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import AccessGate from "../AccessGate";
import { useAccess } from "../session";

const state = (value: string) =>
  Response.json({ state: value, canManagePassword: false, canLock: false });

beforeEach(() => useAccess.setState({ session: undefined, error: undefined }));
afterEach(() => vi.unstubAllGlobals());

it("starts only the session request until the password unlocks the original route", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(state("locked"))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(state("unlocked"));
  vi.stubGlobal("fetch", fetcher);
  window.location.hash = "#/resource";
  const page = vi.fn(() => <div>Library</div>);
  const Page = page;
  render(
    <AccessGate>
      <Page />
    </AccessGate>,
  );
  const password = await screen.findByLabelText("Access password");
  expect(page).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toMatch(/\/access\/session$/);
  fireEvent.change(password, { target: { value: "example" } });
  fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  expect(await screen.findByText("Library")).toBeTruthy();
  expect(window.location.hash).toBe("#/resource");
  expect(fetcher.mock.calls[1][1]).toMatchObject({ method: "POST", credentials: "include" });
});

it("offers retry after an unavailable session and keeps the application unmounted", async () => {
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(state("open"));
  vi.stubGlobal("fetch", fetcher);
  render(
    <AccessGate>
      <div>Library</div>
    </AccessGate>,
  );
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Library")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.getByText("Library")).toBeTruthy());
});
