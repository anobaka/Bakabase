import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import NamingGroupEditor from "../NamingGroupEditor";
import type { NamingPlan } from "../NamingReview";
import type BApi from "@/sdk/BApi";

const { regroup, apply } = vi.hoisted(() => ({ regroup: vi.fn(), apply: vi.fn() }));
vi.mock("@/sdk/BApi", async (importOriginal) => {
  const actual = await importOriginal<{ default: typeof BApi }>();
  return {
    ...actual,
    default: {
      ...actual.default,
      resourceNaming: {
        ...actual.default.resourceNaming,
        regroupResourceNaming: regroup,
        applyResourceNaming: apply,
      },
    },
  };
});

const row = {
  id: "pack",
  sources: ["Collection"],
  suggestedName: "Season 1",
  status: "review",
  isDirectoryRename: true,
  canRegroup: true,
  targetName: "Season 1",
};
const locked = { ...row, id: "locked", sources: ["Managed"], status: "blocked", canRegroup: false };
const plan: NamingPlan = { rootPath: "/media", planId: "original", items: [row, locked] };
const members = ["01.mkv", "13.mkv", "13.zh.ass", "bonus.txt"].map((name) => ({
  source: "Collection/" + name,
  relativePath: name,
  groupId: row.id,
}));
const next = { ...plan, planId: "adjusted" };
const k = (key: string) => "resourceNaming.groupEditor." + key;
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function openFiles() {
  const saved = vi.fn();
  regroup.mockResolvedValueOnce({ code: 0, data: { members } });
  render(
    <NamingGroupEditor rows={[row, locked]} plan={plan} onClose={() => {}} onRegrouped={saved} />,
  );
  expect(screen.queryByText("Managed")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: /Season 1/ }));
  fireEvent.click(screen.getByRole("button", { name: k("load") }));
  await screen.findByRole("checkbox", { name: /Collection\/01\.mkv/ });
  expect(regroup).toHaveBeenCalledWith(
    expect.objectContaining({ groupIds: ["pack"], assignments: undefined }),
    expect.any(Object),
  );
  return saved;
}

it("preselects a guide group for review without loading or applying it automatically", () => {
  render(
    <NamingGroupEditor
      rows={[row, locked]}
      plan={plan}
      initialGroupId={row.id}
      onClose={() => {}}
      onRegrouped={() => {}}
    />,
  );
  expect(screen.getByRole("checkbox", { name: /Season 1/ })).toBeChecked();
  expect(screen.getByRole("button", { name: k("load") })).toBeEnabled();
  expect(regroup).not.toHaveBeenCalled();
  expect(apply).not.toHaveBeenCalled();
});

it("assigns a season and matching subtitle together, and leaves a bonus in place without moving any files", async () => {
  const saved = await openFiles();
  for (const member of members.slice(1, 3))
    fireEvent.click(
      screen.getByRole("checkbox", { name: (name: string) => name.includes(member.source) }),
    );
  expect(screen.getByRole("button", { name: k("update") })).toBeDisabled();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: new RegExp(k("destination")) }));
  await user.click(await screen.findByRole("option", { name: k("create") }));
  fireEvent.change(screen.getByRole("textbox", { name: k("newName") }), {
    target: { value: "Season 2" },
  });
  fireEvent.click(screen.getByRole("button", { name: k("assign") }));

  fireEvent.click(screen.getByRole("checkbox", { name: /Collection\/bonus\.txt/ }));
  await user.click(screen.getByRole("button", { name: new RegExp(k("destination")) }));
  await user.click(await screen.findByRole("option", { name: k("keep") }));
  fireEvent.click(screen.getByRole("button", { name: k("assign") }));
  regroup.mockResolvedValueOnce({ code: 0, data: { members: [], preview: next } });
  fireEvent.click(screen.getByRole("button", { name: k("update") }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(next));
  expect(regroup.mock.calls[1][0]).toEqual({
    rootPath: "/media",
    planId: "original",
    groupIds: ["pack"],
    assignments: members.map(({ source }, i) => ({
      source,
      targetName: ["Season 1", "Season 2", "Season 2", undefined][i],
    })),
  });
  expect(apply).not.toHaveBeenCalled();
});

it("keeps the draft visible if the server rejects it", async () => {
  const saved = await openFiles();
  regroup.mockResolvedValueOnce({ code: 400, message: "RN_STALE" });
  fireEvent.click(screen.getByRole("button", { name: k("update") }));
  expect(await screen.findByRole("alert")).toHaveTextContent("resourceNaming.note.RN_STALE");
  expect(screen.getByText(members[0].source)).toBeInTheDocument();
  expect(saved).not.toHaveBeenCalled();
});
