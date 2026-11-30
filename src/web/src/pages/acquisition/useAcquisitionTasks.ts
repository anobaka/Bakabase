import { useCallback, useEffect, useRef, useState } from "react";
import BApi from "@/sdk/BApi";
import { normalizeAcquisitionFilters } from "./acquisitionFilters";

import {
  mixedAcquisitionPage,
  type AcquisitionListPage,
  type OwnedTaskSummary,
  type TaskQuery,
} from "./mixedAcquisitionList";

const noSummaries: OwnedTaskSummary[] = [];

/** Local rows stay paged. Polls retain a confirmed scope and obsolete filters never supply batch IDs. */
export default function useAcquisitionTasks(
  query: TaskQuery,
  keywordPending = false,
  remote = noSummaries,
  includeLocal = true,
) {
  const { attentionTag: _legacyTag, ...otherQuery } = query;
  const normalizedQuery = { ...otherQuery, ...normalizeAcquisitionFilters(query) };
  const key = JSON.stringify([
    normalizedQuery,
    includeLocal,
    remote.map((row) => [
      row.owner.serverId,
      row.owner.libraryEpoch,
      row.task,
    ]),
  ]);
  // Each dictionary only applies to the filters the service counted. Paging and sorting affect none.
  const stageSearch = [query.stage ?? "all", query.keyword?.trim() ?? ""];
  const runtimeSelection = [query.capabilityId ?? "", query.executionState ?? ""];
  const runtimeScope = JSON.stringify([...stageSearch, query.downloadSource ?? ""]);
  const tagScope = JSON.stringify([runtimeScope, ...runtimeSelection]);
  const sourceScope = JSON.stringify([
    ...stageSearch,
    ...runtimeSelection,
    normalizedQuery.attentionTags,
    normalizedQuery.facts,
  ]);
  const requestQuery = {
    key,
    runtimeScope,
    tagScope,
    sourceScope,
    query: normalizedQuery,
    remote,
    includeLocal,
  };
  const queryRef = useRef(requestQuery);
  queryRef.current = requestQuery;
  const sequence = useRef(0);
  const pending = useRef<AbortController>();
  const [snapshot, setSnapshot] = useState<{
    requestQuery: typeof requestQuery;
    result: AcquisitionListPage;
  }>();
  const [failedResponse, setFailedResponse] = useState<{
    key: string;
    list: AcquisitionListPage;
  }>();
  const failed = failedResponse?.key === key;
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const captured = queryRef.current;
    setLoading(true);
    try {
      const result = await mixedAcquisitionPage(
        captured.query,
        captured.remote,
        captured.includeLocal
          ? async (pageQuery) => {
              const response = await BApi.acquisition.searchAcquisitionTasks(pageQuery, {
                signal: controller.signal,
                sensitiveResponse: true,
                showErrorToast: false,
              });
              if (response.code || !response.data) throw new Error("ACQUISITION_SEARCH_FAILED");
              return response.data;
            }
          : undefined,
      );
      if (request !== sequence.current || controller.signal.aborted) return;
      setSnapshot({ requestQuery: captured, result });
      setFailedResponse(undefined);
    } catch {
      if (request === sequence.current && !controller.signal.aborted) {
        const result = await mixedAcquisitionPage(captured.query, captured.remote);
        if (request !== sequence.current || controller.signal.aborted) return;
        setFailedResponse({ key: captured.key, list: result });
      }
    } finally {
      if (request === sequence.current && !controller.signal.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => {
      sequence.current++;
      pending.current?.abort();
      clearInterval(timer);
    };
  }, [key, load]);
  const current = snapshot?.requestQuery.key === key;
  const confirmed = includeLocal && !failed && !keywordPending ? snapshot : undefined;
  const runtime =
    confirmed?.requestQuery.runtimeScope === runtimeScope ? confirmed.result.local : undefined;
  const tags = confirmed?.requestQuery.tagScope === tagScope ? confirmed.result.local : undefined;
  const sources =
    confirmed?.requestQuery.sourceScope === sourceScope ? confirmed.result.local : undefined;
  return {
    list: current ? snapshot.result : failed ? failedResponse.list : undefined,
    data: current ? snapshot.result.local : undefined,
    stageCounts: failed || !includeLocal ? undefined : snapshot?.result.local?.stageCounts,
    downloadSourceCounts: sources?.downloadSourceCounts,
    queueTaskCount: snapshot?.result.local?.queueTaskCount ?? 0,
    attentionCounts: tags?.attentionCounts,
    factCounts: tags?.factCounts,
    runtimeCapabilityCounts: runtime?.runtimeCapabilityCounts,
    runtimeExecutionStateCounts: runtime?.runtimeExecutionStateCounts,
    // A selected capability can keep its provider label while its new scope loads.
    runtimeCapabilities: snapshot?.result.local?.runtimeCapabilities,
    taskRuntimeFacets: current ? snapshot.result.local?.taskRuntimeFacets : undefined,
    loading: loading || (!current && !failed),
    failed,
    refresh: load,
  };
}
