import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import AiAuditLogPage from ".";

import { BakaUIProvider } from "@/components/bakaui-next/provider";

const search = vi.hoisted(() => vi.fn().mockResolvedValue({ code: 0, data: [] }));

vi.mock("@/sdk/BApi", () => ({
  default: {
    ai: {
      searchLlmUsage: search,
      getAllAiProviders: async () => ({ code: 0, data: [] }),
    },
  },
}));

afterEach(cleanup);

it("keeps the model filter pending until Enter or the search button submits it", async () => {
  const user = userEvent.setup();

  render(
    <BakaUIProvider>
      <AiAuditLogPage />
    </BakaUIProvider>,
  );
  const field = screen.getByRole("searchbox", { name: "configuration.ai.auditLog.model" });

  expect(
    screen.getByRole("button", {
      name: /configuration.ai.auditLog.allProviders.*configuration.ai.auditLog.filterProvider/,
    }),
  ).toBeVisible();
  await user.type(field, "alpha");
  expect(search).toHaveBeenCalledTimes(1);
  await user.keyboard("{Enter}");
  await waitFor(() =>
    expect(search).toHaveBeenLastCalledWith(
      expect.objectContaining({ pageIndex: 0, modelId: "alpha" }),
    ),
  );
  await user.clear(field);
  await user.click(screen.getByRole("button", { name: "common.action.search" }));
  await waitFor(() =>
    expect(search).toHaveBeenLastCalledWith(
      expect.objectContaining({ pageIndex: 0, modelId: undefined }),
    ),
  );
  expect(search).toHaveBeenCalledTimes(3);
});
