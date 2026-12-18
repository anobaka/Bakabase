import type { ReactNode } from "react";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import StartAcquisitionModal from "../components/StartAcquisitionModal";

const createDraft = vi.hoisted(() => vi.fn());

vi.mock("@/components/Acquire/PlanTask/api", () => ({ planTaskApi: { createDraft } }));
vi.mock("@/components/bakaui", () => ({
  Modal: ({
    children,
    footer,
    onOk,
  }: {
    children: ReactNode;
    footer: { okProps: { children: ReactNode; isDisabled: boolean } };
    onOk: () => Promise<void>;
  }) => (
    <div role="dialog">
      {children}
      <button disabled={footer.okProps.isDisabled} onClick={() => void onOk()}>
        {footer.okProps.children}
      </button>
    </div>
  ),
  toast: { success: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("enables draft saving for a title or sources and keeps the title limit", () => {
  render(<StartAcquisitionModal />);
  const title = screen.getByRole("textbox", { name: "acquisition.plan.titleLabel" });
  const links = screen.getByRole("textbox", { name: "acquisition.draft.urls" });
  const save = screen.getByRole("button", { name: "acquisition.draft.save" });

  expect(title).toHaveAttribute("maxlength", "512");
  expect(links.tagName).toBe("TEXTAREA");
  expect(save).toBeDisabled();
  fireEvent.change(title, { target: { value: "Title" } });
  expect(save).toBeEnabled();
  fireEvent.change(title, { target: { value: "   " } });
  expect(save).toBeDisabled();
  fireEvent.change(links, { target: { value: "https://example.com/source" } });
  expect(save).toBeEnabled();
  expect(createDraft).not.toHaveBeenCalled();
});

it("passes trimmed sources in input order and returns the new draft id", async () => {
  const started = vi.fn();

  createDraft.mockResolvedValueOnce({ task: { id: 73 } });
  render(<StartAcquisitionModal onStarted={started} />);
  fireEvent.change(screen.getByRole("textbox", { name: "acquisition.plan.titleLabel" }), {
    target: { value: "  Draft  " },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "acquisition.draft.urls" }), {
    target: { value: " https://example.com/a \n\nhttps://example.com/b " },
  });
  fireEvent.click(screen.getByRole("button", { name: "acquisition.draft.save" }));
  await waitFor(() => expect(started).toHaveBeenCalledWith(73));
  expect(createDraft).toHaveBeenCalledWith({
    title: "Draft",
    sources: [
      { id: "source-1", kind: "auto", url: "https://example.com/a" },
      { id: "source-2", kind: "auto", url: "https://example.com/b" },
    ],
  });
});
