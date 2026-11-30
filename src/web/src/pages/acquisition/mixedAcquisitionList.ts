import type { ManagementSource } from "@/features/management/api";
import type BApi from "@/sdk/BApi";
import type { PlanTask } from "@/components/Acquire/PlanTask/models";
import type { AcquisitionStage } from "@/components/Acquire/taskStage";

import { parseServerTime } from "@/core/serverTime";
import { AcquisitionStatus } from "@/sdk/constants";

export type TaskQuery = Parameters<typeof BApi.acquisition.searchAcquisitionTasks>[0];
export type TaskPage = NonNullable<
  Awaited<ReturnType<typeof BApi.acquisition.searchAcquisitionTasks>>["data"]
>;
export type SyncedTask = Pick<
  PlanTask,
  "id" | "title" | "status" | "waitReason" | "createdAt" | "updatedAt" | "completedAt"
> & {
  stage?: AcquisitionStage;
  editableTitleRevision?: number;
};
export interface OwnedTaskSummary {
  task: SyncedTask;
  owner: ManagementSource;
  canEdit: boolean;
}
export type AcquisitionListRow = OwnedTaskSummary | { task: PlanTask; owner?: undefined };

export function summaryStage(task: SyncedTask): AcquisitionStage | undefined {
  if (task.stage) return task.stage;
  switch (task.status) {
    case AcquisitionStatus.Completed:
      return "completed";
    case AcquisitionStatus.Running:
      return "running";
    case AcquisitionStatus.Failed:
      return "attention";
    case AcquisitionStatus.Cancelled:
      return "cancelled";
    default:
      return undefined;
  }
}

export function summaryMatches(task: SyncedTask, query: TaskQuery) {
  const stage = summaryStage(task);
  if (
    stage === "cancelled"
      ? query.stage !== stage
      : query.stage && query.stage !== "all" && query.stage !== stage
  )
    return false;
  // Runtime, file and provider facets are intentionally absent from synchronized summaries.
  if (
    query.downloadSource ||
    query.capabilityId ||
    query.executionState ||
    query.attentionTag ||
    query.attentionTags?.length ||
    query.facts?.length
  )
    return false;
  const keyword = query.keyword?.trim().toLocaleLowerCase();
  return (
    !keyword ||
    keyword === String(task.id) ||
    keyword === `#${task.id}` ||
    !!task.title?.toLocaleLowerCase().includes(keyword)
  );
}

type RankedRow = { row: AcquisitionListRow; value: number | undefined };
type LocalRankedRow = { row: { task: PlanTask }; value: number | undefined; localPage: TaskPage };
export interface AcquisitionListPage {
  local?: TaskPage;
  rows: AcquisitionListRow[];
  page: number;
  total: number;
}

export async function mixedAcquisitionPage(
  query: TaskQuery,
  remote: OwnedTaskSummary[],
  fetchPage?: (query: TaskQuery) => Promise<TaskPage>,
): Promise<AcquisitionListPage> {
  const requested = query.page ?? 1;
  const size = query.pageSize ?? 24;
  const sort = query.sort ?? "newest";
  const time = (raw?: string | null) => parseServerTime(raw)?.getTime();
  const sorted: RankedRow[] = remote
    .filter(({ task }) => summaryMatches(task, query))
    .map((row) => ({
      row,
      value:
        sort === "newest"
          ? time(row.task.createdAt)
          : sort === "lastProcessed"
            ? time(row.task.completedAt)
            : undefined,
    }));
  const compare = (a: RankedRow, b: RankedRow) => {
    if (a.value !== b.value) {
      if (a.value === undefined) return 1;
      if (b.value === undefined) return -1;
      return sort === "sizeAsc" ? a.value - b.value : b.value - a.value;
    }
    return (
      b.row.task.id - a.row.task.id ||
      (a.row.owner?.serverId ?? "").localeCompare(b.row.owner?.serverId ?? "") ||
      (a.row.owner?.libraryEpoch ?? "").localeCompare(b.row.owner?.libraryEpoch ?? "")
    );
  };
  sorted.sort(compare);
  if (!fetchPage) {
    const page = Math.min(requested, Math.max(1, Math.ceil(sorted.length / size)));
    return {
      total: sorted.length,
      page,
      rows: sorted.slice((page - 1) * size, page * size).map((item) => item.row),
    };
  }
  if (!sorted.length) {
    const local = await fetchPage(query);
    return {
      local,
      page: local.page ?? requested,
      total: local.totalCount ?? 0,
      rows: (local.items ?? []).map((task) => ({ task })),
    };
  }

  const pages = new Map<number, TaskPage>();
  const first = await fetchPage({ ...query, mixedDeviceOrder: true });
  pages.set(first.page ?? requested, first);
  const count = first.totalCount ?? 0;
  const total = count + sorted.length;
  const page = Math.min(requested, Math.max(1, Math.ceil(total / size)));
  const offset = (page - 1) * size;
  const readLocal = fetchPage;
  async function localAt(index: number): Promise<LocalRankedRow> {
    const number = Math.floor(index / size) + 1;
    let data = pages.get(number);
    if (!data) {
      data = await readLocal({ ...query, mixedDeviceOrder: true, page: number });
      if (data.page !== number || data.totalCount !== count)
        throw new Error("Acquisition list changed");
      pages.set(number, data);
    }
    const task = data.items?.[index % size];
    const expectedId = first.filteredTaskIds?.[index];
    if (!task || (expectedId != null && task.id !== expectedId))
      throw new Error("Acquisition list changed");
    const value =
      sort === "newest"
        ? time(task.createdAt)
        : sort === "lastProcessed"
          ? time(data.lastProcessedAt?.[task.id])
          : (data.sizeEstimates?.[task.id]?.bytes ?? undefined);
    return { row: { task }, value, localPage: data };
  }

  // Split the two sorted lists at the requested global offset. A deep link to
  // page N needs only logarithmic page probes, even with thousands of local tasks.
  let low = Math.max(0, offset - sorted.length);
  let high = Math.min(offset, count);
  while (low < high) {
    const local = Math.floor((low + high) / 2);
    const remaining = offset - local;
    if (remaining > 0 && compare(await localAt(local), sorted[remaining - 1]) < 0) low = local + 1;
    else high = local;
  }
  let local = low;
  let other = offset - low;
  const rows: AcquisitionListRow[] = [];
  const localItems: PlanTask[] = [];
  const sizeEstimates: NonNullable<TaskPage["sizeEstimates"]> = {};
  const taskFacts: NonNullable<TaskPage["taskFacts"]> = {};
  const taskRuntimeFacets: NonNullable<TaskPage["taskRuntimeFacets"]> = {};
  const lastProcessedAt: NonNullable<TaskPage["lastProcessedAt"]> = {};
  while (rows.length < size && (local < count || other < sorted.length)) {
    const next = local < count ? await localAt(local) : undefined;
    if (next && (other === sorted.length || compare(next, sorted[other]) <= 0)) {
      const row = next.row;
      const data = next.localPage;
      const id = row.task.id;
      rows.push(row);
      localItems.push(row.task);
      if (data.sizeEstimates?.[id]) sizeEstimates[id] = data.sizeEstimates[id];
      if (data.taskFacts?.[id]) taskFacts[id] = data.taskFacts[id];
      if (data.taskRuntimeFacets?.[id]) taskRuntimeFacets[id] = data.taskRuntimeFacets[id];
      if (data.lastProcessedAt && id in data.lastProcessedAt)
        lastProcessedAt[id] = data.lastProcessedAt[id];
      local++;
    } else {
      rows.push(sorted[other++].row);
    }
  }
  // Batch IDs and counts always remain those of the local query. Join only the
  // page-scoped maps needed by the local rows straddling a native page boundary.
  return {
    rows,
    page,
    total,
    local: {
      ...first,
      items: localItems,
      sizeEstimates,
      taskFacts,
      taskRuntimeFacets,
      lastProcessedAt,
    },
  };
}
