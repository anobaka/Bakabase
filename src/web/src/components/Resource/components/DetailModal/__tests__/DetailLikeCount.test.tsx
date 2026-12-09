import type * as ReactI18next from "react-i18next";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import DetailLikeCount from "../DetailLikeCount";

const api = vi.hoisted(() => ({
  resource: { resetResourceLikeCount: vi.fn() },
}));

vi.mock("@/features/management/resourceContext", () => ({
  useResourceApi: () => api,
  useResourceOwner: () => undefined,
}));
vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof ReactI18next>()),
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) => `${key}:${options?.count ?? ""}`,
  }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("renders a yellow warning thumbs-up icon consistent with cover like badges", () => {
  render(<DetailLikeCount count={5} id={41} onCountChange={vi.fn()} />);

  const button = screen.getByRole("button", { name: "resource.detail.likes:5" });
  const icon = button.querySelector("svg");

  expect(icon).toBeTruthy();
  expect(icon).toHaveAttribute("aria-hidden", "true");
  expect(icon?.getAttribute("class")).toContain("text-warning");
});
