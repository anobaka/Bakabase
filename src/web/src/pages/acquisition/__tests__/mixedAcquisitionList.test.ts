import { expect, it, vi } from "vitest";

import type { OwnedTaskSummary, SyncedTask, TaskPage, TaskQuery } from "../mixedAcquisitionList";
import type { PlanTask } from "@/components/Acquire/PlanTask/models";

import { mixedAcquisitionPage, summaryMatches } from "../mixedAcquisitionList";
import { AcquisitionStatus } from "@/sdk/constants";

const emptyPage: TaskPage = {
  items: [],
  totalCount: 0,
  totalTasks: 0,
  queueTaskCount: 0,
  page: 1,
  pageSize: 24,
  stageCounts: {},
  downloadSourceCounts: {},
  attentionCounts: {},
  factCounts: {},
  runtimeCapabilityCounts: {},
  runtimeExecutionStateCounts: {},
  runtimeCapabilities: [],
  taskRuntimeFacets: {},
  taskFacts: {},
  filteredTaskIds: [],
  checkableTaskIds: [],
  taskIdsTruncated: false,
  sizeEstimates: {},
};
const baseQuery = { stage: "all", page: 1, pageSize: 24 };
const owner = {
  serverId: "NAS",
  libraryEpoch: "A",
  isLocal: false,
  available: false,
  name: "NAS",
  contractVersion: 1,
};
const remote = (id: number, ticks: number): OwnedTaskSummary => ({
  task: {
    id,
    createdAt: new Date(ticks).toISOString(),
    status: AcquisitionStatus.Completed,
    title: "chapter",
  } as SyncedTask,
  owner,
  canEdit: false,
});

it("locates a global page inside two interleaved lists without fetching all preceding local pages", async () => {
  const local = Array.from(
    { length: 9000 },
    (_, i) =>
      ({
        id: 9000 - i,
        createdAt: new Date((9000 - i) * 2000).toISOString(),
      }) as PlanTask,
  );
  const summaries = local.map((task) => remote(task.id, task.id * 2000 - 1000));
  const fetch = vi.fn(async (query: TaskQuery) => {
    expect(query.mixedDeviceOrder).toBe(true);
    const size = query.pageSize!,
      page = Math.min(Math.ceil(local.length / size), query.page!);
    const items = local.slice((page - 1) * size, page * size);
    return {
      ...emptyPage,
      items,
      totalCount: local.length,
      page,
      sizeEstimates: Object.fromEntries(
        items.map((task) => [task.id, { bytes: task.id, basis: "delivered", partial: false }]),
      ),
    };
  });
  const result = await mixedAcquisitionPage({ ...baseQuery, page: 600 }, summaries, fetch);
  const expected = local
    .flatMap((task) => [`local/${task.id}`, `NAS/${task.id}`])
    .slice(599 * 24, 600 * 24);
  expect(result.total).toEqual(18000);
  expect(result.rows.map((row) => `${row.owner?.serverId || "local"}/${row.task.id}`)).toEqual(
    expected,
  );
  expect(result.local?.items?.map((t) => t.id)).toEqual(
    result.rows.filter((row) => !row.owner).map((row) => row.task.id),
  );
  expect(Object.keys(result.local!.sizeEstimates).sort()).toEqual(
    result.local!.items.map((task) => String(task.id)).sort(),
  );
  expect(fetch.mock.calls.length).toBeLessThan(17);
});

it("merges unknown sizes last and does not claim local-only facets for a replica", async () => {
  const summary = remote(7, 100);
  expect(summaryMatches(summary.task, { ...baseQuery, stage: "completed", keyword: "#7" })).toBe(
    true,
  );
  expect(summaryMatches(summary.task, { ...baseQuery, stage: "attention" })).toBe(false);
  expect(summaryMatches(summary.task, { ...baseQuery, facts: ["downloadedPending"] })).toBe(false);
  for (const sort of ["sizeAsc", "sizeDesc", "lastProcessed"]) {
    const result = await mixedAcquisitionPage({ ...baseQuery, sort }, [summary], async () => ({
      ...emptyPage,
      items: [{ id: 6 } as PlanTask, { id: 4 } as PlanTask],
      totalCount: 2,
      page: 1,
      sizeEstimates: { 6: { bytes: 0, basis: "measured", partial: false } },
      lastProcessedAt: { 6: new Date(1000).toISOString() },
    }));
    expect(result.rows.map((row) => row.task.id)).toEqual([6, 7, 4]);
  }
});

it("retains older waiting summaries without inferring a preparation stage or edit permission", async () => {
  const item = remote(5, 0);
  item.task.status = AcquisitionStatus.Waiting;
  expect(summaryMatches(item.task, { ...baseQuery, keyword: "chapter" })).toBe(true);
  expect(summaryMatches(item.task, { ...baseQuery, stage: "preparing" })).toBe(false);
  const result = await mixedAcquisitionPage({ ...baseQuery, page: 4 }, [item]);
  expect(result.page).toBe(1);
  expect(result.rows).toEqual([item]);
});
