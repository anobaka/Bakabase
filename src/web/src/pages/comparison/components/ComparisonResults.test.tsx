import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Group, Plan } from "./reviewSelection";
import ComparisonResults from "./ComparisonResults";
import { resourceChangedChannel } from "@/services/ResourceChangedChannel";
import {
  chooseKeeper,
  reconcileGroups,
  selectedResourceIds,
  updateSelection,
} from "./reviewSelection";

const api = vi.hoisted(() => ({
  search: vi.fn(),
  matches: vi.fn(),
  pair: vi.fn(),
  group: vi.fn(),
  resources: vi.fn(),
  hide: vi.fn(),
  portal: vi.fn(),
}));
vi.mock("@/sdk/BApi", () => ({
  default: {
    comparison: {
      searchComparisonResults: api.search,
      getComparisonDirectMatches: api.matches,
      getComparisonDirectPair: api.pair,
      getComparisonResultGroup: api.group,
      hideComparisonResultGroup: api.hide,
    },
    resource: { getResourcesByKeys: api.resources },
  },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (s: string, args?: Record<string, unknown>) =>
      args ? s + " " + Object.values(args).join(" ") : s,
  }),
}));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: api.portal }),
}));
vi.mock("@/components/Resource/components/DetailModal", () => ({
  default: function ResourceDetails() {
    return null;
  },
}));
vi.mock("@/components/Resource/components/ReviewedResourceDeleteModal", () => ({
  default: function ReviewedDelete() {
    return null;
  },
}));
vi.mock("@/components/Resource/components/PlayControl", () => ({ default: () => null }));
vi.mock("@/components/Resource/components/PlayControl/PlaybackButtons", () => ({
  ResourceCardPlaybackButton: () => null,
}));
vi.mock("@/components/Resource/components/ResourceCover", () => ({ default: () => null }));
vi.mock("@/components/Resource/components/ContextMenu", () => ({
  default: ({
    children,
    deleteDisabled,
    onDeleteRequested,
    contextResource,
  }: {
    children: ReactNode;
    deleteDisabled?: boolean;
    onDeleteRequested: (ids: number[]) => void;
    contextResource: { id: number };
  }) => (
    <div>
      {children}
      <button
        aria-label={"menu delete " + contextResource.id}
        disabled={deleteDisabled}
        onClick={() => onDeleteRequested([contextResource.id])}
      />
    </div>
  ),
}));
vi.mock("./ComparisonNetworkGraph", () => ({ default: () => null }));
vi.mock("@/components/Chips/Property/BriefProperty", () => ({ default: () => null }));
vi.mock("@/components/bakaui", () => ({
  Button: ({
    children,
    onPress,
    isDisabled,
    "aria-label": label,
    "aria-expanded": expanded,
  }: any) => (
    <button
      disabled={isDisabled}
      aria-label={label}
      aria-expanded={expanded}
      onClick={() => onPress?.()}
    >
      {children}
    </button>
  ),
  Checkbox: ({ children, isSelected, onValueChange, isDisabled, "aria-label": label }: any) => (
    <label>
      <input
        type="checkbox"
        checked={isSelected}
        disabled={isDisabled}
        aria-label={label}
        onChange={(e) => onValueChange(e.target.checked)}
      />
      {children}
    </label>
  ),
  Pagination: ({ page, total, onChange, "aria-label": label }: any) => (
    <nav aria-label={label}>
      <button disabled={page <= 1} onClick={() => onChange(page - 1)}>
        prev
      </button>
      <button disabled={page >= total} onClick={() => onChange(page + 1)}>
        next
      </button>
    </nav>
  ),
  NumberInput: () => null,
  Divider: () => <hr />,
  Chip: ({ children }: any) => <span>{children}</span>,
  Spinner: () => <span>loading</span>,
  toast: { danger: vi.fn(), warning: vi.fn() },
  Modal: ({ children, title, onClose }: any) => (
    <div role="dialog" aria-label={title}>
      {children}
      <button onClick={onClose}>close</button>
    </div>
  ),
}));
vi.mock("@/components/utils", () => ({ humanFileSize: (bytes: number) => bytes + " B" }));
const plan: Plan = {
  id: 8,
  name: "Plan",
  rules: [],
  preferenceWeights: [],
  createdAt: "",
  threshold: 90,
};
const group = (gid: number, ids: number[]) => ({
  id: gid,
  planId: 8,
  memberCount: ids.length,
  createdAt: "",
  isHidden: false,
  members: ids.map((resourceId, i) => ({
    id: resourceId,
    resourceId,
    groupId: gid,
    isSuggestedPrimary: i === 0,
    sizeBytes: i === 0 ? 0 : undefined,
  })),
});
let groups: Group[];
beforeEach(() => {
  vi.clearAllMocks();
  groups = [
    group(1, [1, 2, 3]),
    group(
      2,
      Array.from({ length: 1003 }, (_, i) => i + 100),
    ),
  ];
  api.search.mockImplementation(async (_: number, params: { pageIndex: number }) => ({
    code: 0,
    totalCount: 11,
    hiddenCount: 0,
    data: params.pageIndex === 0 ? groups.filter((g) => g.id < 3) : groups.filter((g) => g.id >= 3),
  }));
  api.group.mockImplementation(async (_: number, id: number) => ({
    code: 0,
    data: groups.find((g) => g.id === id),
  }));
  api.matches.mockImplementation(
    async (_: number, inputs: { groupId: number; keeperResourceId: number }[]) => ({
      code: 0,
      data: inputs.map((input) => ({
        ...input,
        matches: (input.groupId === 1
          ? input.keeperResourceId === 1
            ? [2]
            : [1, 3]
          : input.groupId === 2
            ? [1102]
            : [12]
        ).map((resourceId) => ({ resourceId, totalScore: 96 })),
      })),
    }),
  );
  api.resources.mockImplementation(async ({ ids }: { ids: number[] }) => ({
    code: 0,
    data: ids.map((id) => ({ id, displayName: "Item " + id, path: "/photos/" + id })),
  }));
  api.pair.mockResolvedValue({
    code: 0,
    data: {
      resource1Id: 2,
      resource2Id: 1,
      totalScore: 96,
      ruleScores: [{ ruleId: 42, order: 0, score: 0.96, weight: 2, value1: "abc", value2: "abcd" }],
    },
  });
});
afterEach(cleanup);
const btn = (text: string) => screen.getByRole("button", { name: text });
const row = (id: number) =>
  within(document.querySelector<HTMLElement>('[data-resource-id="' + id + '"]')!);

it("selects only direct neighbors, including a collapsed group's off-screen members, and removes an automatic pick when it becomes the keeper", async () => {
  const user = userEvent.setup();
  render(<ComparisonResults plan={plan} />);
  await screen.findByText("comparison.review.direct 96");
  expect(screen.queryByText("Item 1102")).toBeNull();
  expect(row(1).getByRole("checkbox")).toBeEnabled();
  expect(row(1).getByRole("checkbox")).not.toBeChecked();
  expect(row(1).getByText("0 B")).toBeInTheDocument();
  expect(row(2).getByText("comparison.review.sizeUnknown")).toBeInTheDocument();
  await user.click(btn("comparison.review.selectPage"));
  expect(screen.getByRole("status")).toHaveTextContent("comparison.review.selected 2");
  expect(row(2).getByRole("checkbox")).toBeChecked();
  expect(row(3).getByRole("checkbox")).not.toBeChecked();
  expect(row(3).getByText("comparison.review.indirect")).toBeInTheDocument();
  await user.click(row(2).getByRole("button", { name: /comparison.review.inspectScore/ }));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText("abc")).toBeVisible();
  expect(api.pair).toHaveBeenCalledWith(
    8,
    1,
    { keeperResourceId: 1, resourceId: 2 },
    expect.anything(),
  );
  await user.click(within(dialog).getByText("close"));
  await user.click(row(2).getByRole("button", { name: "comparison.review.setKeeper" }));
  await waitFor(() => expect(row(2).getByText("comparison.review.keeper")).toBeVisible());
  expect(row(2).getByRole("checkbox")).not.toBeChecked();
  expect(screen.getByRole("status")).toHaveTextContent("comparison.review.selected 1");
  await user.click(row(3).getByRole("checkbox"));
  await user.click(btn("comparison.review.delete"));
  await waitFor(() => expect(api.portal).toHaveBeenCalled());
  const props = api.portal.mock.lastCall![1];
  expect(props.ids.sort((a: number, b: number) => a - b)).toEqual([3, 1102]);
  expect(props.comparisonGroups).toEqual([
    { planId: 8, groupId: 1, keeperResourceId: 2, resourceIds: [3] },
    { planId: 8, groupId: 2, keeperResourceId: 100, resourceIds: [1102] },
  ]);
  groups = [group(1, [1, 2])];
  act(() => props.onDeleted([3, 1102]));
  await waitFor(() => expect(document.querySelector('[data-resource-id="3"]')).toBeNull());
  expect(screen.getByRole("status")).toHaveTextContent("comparison.review.selected 0");
});

it("preserves manual choices across pages and drops externally dissolved groups before deletion", async () => {
  groups.push(group(3, [11, 12]));
  const user = userEvent.setup();
  render(<ComparisonResults plan={plan} />);
  await screen.findByText("comparison.review.direct 96");
  await user.click(row(3).getByRole("checkbox"));
  const pager = within(screen.getByRole("navigation", { name: "comparison.review.groupPage" }));
  await user.click(pager.getByRole("button", { name: "next" }));
  await screen.findByText("Item 12");
  await user.click(row(12).getByRole("checkbox"));
  expect(screen.getByRole("status")).toHaveTextContent("comparison.review.selected 2");
  groups = groups.filter((g) => g.id !== 1);
  act(() => resourceChangedChannel.publish([1]));
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("comparison.review.selected 1"),
  );
  await user.click(btn("comparison.review.delete"));
  await waitFor(() => expect(api.portal).toHaveBeenCalled());
  expect(api.portal.mock.lastCall![1].ids).toEqual([12]);
});

it("preserves explicit picks while changing the keeper, deduplicates IDs, and discards hidden and missing members", () => {
  let reviews = reconcileGroups(new Map(), [group(1, [1, 2, 3]), group(2, [3, 2])]);
  reviews = updateSelection(reviews, 1, [1, 2], true);
  reviews = updateSelection(reviews, 1, [1, 2, 3], true, "candidate");
  reviews = updateSelection(reviews, 2, [2], true);
  expect(selectedResourceIds(reviews)).toEqual([1, 2, 3]);
  reviews = chooseKeeper(reviews, 1, 2);
  expect(reviews.get(1)?.selected.get(2)).toBe("manual");
  reviews = chooseKeeper(reviews, 1, 3);
  expect(reviews.get(1)?.selected.has(3)).toBe(false);
  reviews = reconcileGroups(reviews, [{ ...group(2, [3, 2]), isHidden: true }, group(1, [1, 3])]);
  expect(selectedResourceIds(reviews)).toEqual([1]);
});

it("asks for a fresh review when the off-page keeper leaves and preserves the explicit pick after refresh", async () => {
  groups.push(group(3, [11, 12]));
  const user = userEvent.setup();
  render(<ComparisonResults plan={plan} />);
  await screen.findByText("comparison.review.direct 96");
  await user.click(row(2).getByRole("checkbox"));
  await user.click(
    within(screen.getByRole("navigation", { name: "comparison.review.groupPage" })).getByRole(
      "button",
      { name: "next" },
    ),
  );
  await screen.findByText("Item 12");
  groups[0] = group(1, [2, 3]);
  const reads = api.search.mock.calls.length;
  await user.click(btn("comparison.review.delete"));
  await waitFor(() => expect(api.search.mock.calls.length).toBeGreaterThan(reads));
  expect(api.portal).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toHaveTextContent("comparison.review.selected 1");
  await user.click(btn("comparison.review.delete"));
  await waitFor(() =>
    expect(api.portal.mock.lastCall?.[1].comparisonGroups).toEqual([
      { planId: 8, groupId: 1, keeperResourceId: 2, resourceIds: [2] },
    ]),
  );
});

it("can review the suggested entry from its context menu without changing the checkbox selection", async () => {
  const user = userEvent.setup();
  render(<ComparisonResults plan={plan} />);
  await screen.findByText("comparison.review.direct 96");
  await user.click(row(2).getByRole("checkbox"));
  await user.click(btn("menu delete 1"));
  await waitFor(() =>
    expect(api.portal.mock.lastCall?.[1]).toMatchObject({
      ids: [1],
      comparisonGroups: [{ planId: 8, groupId: 1, keeperResourceId: 1, resourceIds: [1] }],
    }),
  );
  expect(row(1).getByRole("checkbox")).not.toBeChecked();
  expect(row(2).getByRole("checkbox")).toBeChecked();
});

it("selects an entire group across member pages and permits confirming every member", async () => {
  const user = userEvent.setup();
  render(<ComparisonResults plan={plan} />);
  await screen.findByText("comparison.review.direct 96");
  const large = within(document.querySelector<HTMLElement>('[data-group-id="2"]')!);
  await user.click(large.getByRole("button", { name: "comparison.review.selectAll" }));
  expect(screen.getByRole("status")).toHaveTextContent("comparison.review.selected 1003");
  expect(screen.queryByText("Item 1102")).toBeNull();
  await user.click(btn("comparison.review.delete"));
  await waitFor(() => expect(api.portal).toHaveBeenCalled());
  const expected = groups[1].members!.map((member) => member.resourceId);
  expect(api.portal.mock.lastCall![1].ids).toEqual(expected);
  expect(api.portal.mock.lastCall![1].comparisonGroups).toEqual([
    { planId: 8, groupId: 2, keeperResourceId: 100, resourceIds: expected },
  ]);
});

it("ignores an older keeper's response when direct matches finish out of order", async () => {
  let finish!: (r: unknown) => void;
  api.matches.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const user = userEvent.setup();
  render(<ComparisonResults plan={plan} />);
  await screen.findByText("Item 2");
  await user.click(row(2).getByRole("button", { name: "comparison.review.setKeeper" }));
  expect(await row(3).findByText("comparison.review.direct 96")).toBeVisible();
  await act(async () =>
    finish({
      code: 0,
      data: [{ groupId: 1, keeperResourceId: 1, matches: [{ resourceId: 2, totalScore: 99 }] }],
    }),
  );
  expect(row(3).getByText("comparison.review.direct 96")).toBeVisible();
  expect(row(2).getByText("comparison.review.keeper")).toBeVisible();
  expect(row(2).getByRole("checkbox")).toBeEnabled();
});

it("retains explicit picks while refreshing a temporarily missing match response", async () => {
  let respond!: (value: unknown) => void;
  api.matches.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        respond = resolve;
      }),
  );
  const user = userEvent.setup();
  render(<ComparisonResults plan={plan} />);
  await screen.findByRole("button", { name: "Item 1" });
  await user.click(row(1).getByRole("checkbox"));
  await act(async () => respond({ code: 0, data: [] }));
  await screen.findByText("comparison.review.direct 96");
  expect(row(1).getByRole("checkbox")).toBeChecked();
  expect(screen.getByRole("status")).toHaveTextContent("comparison.review.selected 1");
});
