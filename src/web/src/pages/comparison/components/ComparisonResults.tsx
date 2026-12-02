import type { Resource as ResourceModel } from "@/core/models/Resource";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuFilter, LuRefreshCw, LuTrash2 } from "react-icons/lu";
import BApi from "@/sdk/BApi";
import { ResourceAdditionalItem } from "@/sdk/constants";
import { Button, Checkbox, NumberInput, Pagination, Spinner, toast } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import ReviewedResourceDeleteModal from "@/components/Resource/components/ReviewedResourceDeleteModal";
import { resourceChangedChannel } from "@/services/ResourceChangedChannel";
import ComparisonResultGroup, { compactGroupSize, memberPageSize } from "./ComparisonResultGroup";
import {
  chooseKeeper,
  reconcileGroups,
  selectedResourceIds,
  updateSelection,
  type Group,
  type Plan,
  type Reviews,
} from "./reviewSelection";
import "./ComparisonResults.scss";

const groupsPerPage = 10;
type ScoreMap = Map<number, Map<number, number>>;

function Review({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [page, setPage] = useState(1);
  const [minMemberCount, setMinMemberCount] = useState(2);
  const [includeHidden, setIncludeHidden] = useState(false);
  const [filters, setFilters] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const [result, setResult] = useState({ groups: [] as Group[], total: 0, hidden: 0 });
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [reviews, setReviews] = useState<Reviews>(() => new Map());
  const reviewsRef = useRef(reviews);
  reviewsRef.current = reviews;
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const [memberPages, setMemberPages] = useState<Record<number, number>>({});
  const [checking, setChecking] = useState(false);
  const lastRevision = useRef(-1);
  const loadedQuery = useRef("");

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 180);
    };
    const unsubscribe = resourceChangedChannel.subscribe(schedule);
    window.addEventListener("focus", schedule);
    return () => {
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("focus", schedule);
    };
  }, [refresh]);

  useEffect(() => {
    const request = new AbortController();
    const options = { signal: request.signal, showErrorToast: false };
    const query = [page, minMemberCount, includeHidden].join("/");
    // Keep focused rows and open context menus mounted during background refreshes.
    if (loadedQuery.current !== query) setListState("loading");
    (async () => {
      const response = await BApi.comparison.searchComparisonResults(
        plan.id,
        {
          pageIndex: page - 1,
          pageSize: groupsPerPage,
          minMemberCount,
          includeHidden,
        },
        options,
      );
      if (request.signal.aborted) return;
      if (response.code) throw new Error(response.message);
      const pages = Math.max(1, Math.ceil(response.totalCount / groupsPerPage));
      if (page > pages) {
        setPage(pages);
        return;
      }
      const groups = response.data ?? [];
      const live: Group[] = [...groups];
      const missing: number[] = [];
      if (lastRevision.current !== revision) {
        // A deletion can split or dissolve a selected group on a different page.
        const visible = new Set(groups.map((group) => group.id));
        const tracked = [...reviewsRef.current].filter(
          ([id, entry]) => !visible.has(id) && entry.selected.size,
        );
        await Promise.all(
          tracked.map(async ([id]) => {
            const detail = await BApi.comparison.getComparisonResultGroup(plan.id, id, options);
            if (detail.code) throw new Error(detail.message);
            if (detail.data?.planId === plan.id) live.push(detail.data);
            else missing.push(id);
          }),
        );
      }
      if (request.signal.aborted) return;
      lastRevision.current = revision;
      loadedQuery.current = query;
      setReviews((previous) => reconcileGroups(previous, live, missing));
      setResult({ groups, total: response.totalCount, hidden: response.hiddenCount });
      setListState("ready");
    })().catch(() => {
      if (!request.signal.aborted) setListState("error");
    });
    return () => request.abort();
  }, [plan.id, page, minMemberCount, includeHidden, revision]);

  const visible = result.groups.flatMap((group) => {
    const review = reviews.get(group.id);
    if (!review) return [];
    const open = review.members.length <= compactGroupSize || expanded.has(group.id);
    const memberPage = Math.min(
      memberPages[group.id] || 1,
      Math.ceil(review.members.length / memberPageSize),
    );
    const rows = open
      ? [review.keeper, ...review.members.filter((id) => id !== review.keeper)].slice(
          (memberPage - 1) * memberPageSize,
          memberPage * memberPageSize,
        )
      : [];
    return [{ group, review, open, rows, memberPage }];
  });
  const resourceKey = [...new Set(visible.flatMap(({ rows, review }) => [review.keeper, ...rows]))]
    .sort((a, b) => a - b)
    .join(",");
  const matchKey = visible.map(({ group, review }) => group.id + ":" + review.keeper).join(",");
  const [resources, setResources] = useState<Map<number, ResourceModel>>(() => new Map());
  const [resourceError, setResourceError] = useState(false);
  const [neighbors, setNeighbors] = useState<{
    key: string;
    revision: number;
    data: ScoreMap;
    error: boolean;
  }>();
  const staleMatches = useRef("");
  const current =
    neighbors?.key === matchKey && neighbors.revision === revision ? neighbors : undefined;

  useEffect(() => {
    if (!resourceKey) return;
    const request = new AbortController();
    const ids = resourceKey.split(",").map(Number);
    setResourceError(false);
    // The resource API accepts IDs in a GET query. Keep its URL bounded for large expanded groups.
    const batches = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
      ids.slice(i * 100, (i + 1) * 100),
    );
    Promise.all(
      batches.map(async (batch) => {
        const response = await BApi.resource.getResourcesByKeys(
          { ids: batch, additionalItems: ResourceAdditionalItem.All },
          { signal: request.signal, showErrorToast: false },
        );
        if (response.code) throw new Error(response.message);
        return response.data ?? [];
      }),
    )
      .then((pages) => {
        if (!request.signal.aborted)
          setResources(new Map(pages.flat().map((item) => [item.id, item as ResourceModel])));
      })
      .catch(() => {
        if (!request.signal.aborted) setResourceError(true);
      });
    return () => request.abort();
  }, [resourceKey, revision]);

  useEffect(() => {
    if (!matchKey) return;
    const request = new AbortController();
    const requests = matchKey.split(",").map((part) => {
      const [groupId, keeperResourceId] = part.split(":").map(Number);
      return { groupId, keeperResourceId };
    });
    BApi.comparison
      .getComparisonDirectMatches(plan.id, requests, {
        signal: request.signal,
        showErrorToast: false,
      })
      .then((response) => {
        if (request.signal.aborted) return;
        if (response.code) throw new Error(response.message);
        const data: ScoreMap = new Map();
        for (const group of response.data ?? []) {
          if (
            requests.some(
              (r) => r.groupId === group.groupId && r.keeperResourceId === group.keeperResourceId,
            )
          ) {
            data.set(
              group.groupId,
              new Map(group.matches.map((match) => [match.resourceId, match.totalScore])),
            );
          }
        }
        const missing = requests
          .filter((group) => !data.has(group.groupId))
          .map((group) => group.groupId);
        if (!missing.length) staleMatches.current = "";
        else if (staleMatches.current !== matchKey) {
          staleMatches.current = matchKey;
          refresh();
        }
        if (missing.length)
          setReviews((previous) => {
            const next = new Map(previous);
            for (const id of missing) {
              const old = next.get(id);
              if (old) next.set(id, { ...old, selected: new Set() });
            }
            return next;
          });
        setNeighbors({ key: matchKey, revision, data, error: missing.length > 0 });
      })
      .catch(() => {
        if (!request.signal.aborted)
          setNeighbors({ key: matchKey, revision, data: new Map(), error: true });
      });
    return () => request.abort();
  }, [plan.id, matchKey, revision, refresh]);

  const picked = useMemo(() => selectedResourceIds(reviews), [reviews]);
  const selectCandidates = (groups: Group[]) =>
    setReviews((previous) => {
      let next = previous;
      for (const group of groups) {
        const scores = current?.data.get(group.id);
        if (scores && !group.isHidden) next = updateSelection(next, group.id, scores.keys(), true);
      }
      return next;
    });

  const deleteResources = async (target?: { groupId: number; id: number }) => {
    const idsToDelete = target ? [target.id] : picked;
    const requested = new Set(idsToDelete);
    if (
      checking ||
      !idsToDelete.length ||
      (target && [...reviews.values()].some((group) => group.keeper === target.id))
    )
      return;
    setChecking(true);
    try {
      const chosen = [...reviews].filter(([id, group]) =>
        target ? id === target.groupId : group.selected.size > 0,
      );
      if (!chosen.length || (target && chosen[0][1].keeper === target.id)) return;
      const live = await Promise.all(
        chosen.map(async ([id]) => {
          const detail = await BApi.comparison.getComparisonResultGroup(plan.id, id);
          if (detail.code) throw new Error(detail.message);
          return detail.data;
        }),
      );
      const latest = reviewsRef.current;
      const latestIds = target ? idsToDelete : selectedResourceIds(latest);
      const changed =
        latestIds.length !== idsToDelete.length ||
        (target && [...latest.values()].some((group) => group.keeper === target.id)) ||
        live.some((item, i) => {
          const [id, group] = chosen[i];
          const memberIds = new Set(item?.members?.map((m) => m.resourceId));
          return (
            !item ||
            item.planId !== plan.id ||
            item.id !== id ||
            item.isHidden ||
            !memberIds.has(group.keeper) ||
            latest.get(id)?.keeper !== group.keeper ||
            (target ? [target.id] : [...group.selected]).some(
              (selected) =>
                !memberIds.has(selected) || (!target && !latest.get(id)?.selected.has(selected)),
            )
          );
        });
      if (changed) {
        toast.warning(t("comparison.review.changed"));
        refresh();
        return;
      }
      createPortal(ReviewedResourceDeleteModal, {
        ids: idsToDelete,
        comparisonGroups: chosen.map(([groupId, group]) => ({
          planId: plan.id,
          groupId,
          keeperResourceId: group.keeper,
          resourceIds: target ? [target.id] : [...group.selected].filter((id) => requested.has(id)),
        })),
        onSelectionChanged: refresh,
        onDeleted: (ids: number[]) => {
          const removed = new Set(ids);
          setReviews(
            (previous) =>
              new Map(
                [...previous].map(([id, group]) => [
                  id,
                  {
                    ...group,
                    selected: new Set(
                      [...group.selected].filter((candidate) => !removed.has(candidate)),
                    ),
                  },
                ]),
              ),
          );
          refresh();
        },
      });
    } catch {
      toast.danger(t("comparison.review.loadFailed"));
    } finally {
      setChecking(false);
    }
  };

  const hide = async (group: Group) => {
    try {
      const operation = group.isHidden
        ? BApi.comparison.unhideComparisonResultGroup
        : BApi.comparison.hideComparisonResultGroup;
      const response = await operation(plan.id, group.id);
      if (response.code) throw new Error(response.message);
      if (!group.isHidden)
        setReviews((previous) => {
          const next = new Map(previous);
          next.delete(group.id);
          return next;
        });
      refresh();
    } catch {
      toast.danger(t("comparison.review.updateFailed"));
    }
  };
  const pages = Math.ceil(result.total / groupsPerPage);
  return (
    <div className="comparison-review">
      <div className="comparison-toolbar">
        <div>
          <strong>{t("comparison.review.groups", { count: result.total })}</strong>
          <small>
            {t("comparison.label.threshold")} {plan.threshold}%
            {result.hidden > 0 && " · " + t("comparison.review.hidden", { count: result.hidden })}
          </small>
        </div>
        <div className="comparison-toolbar-actions">
          <Button
            size="sm"
            variant="light"
            aria-expanded={filters}
            onPress={() => setFilters((value) => !value)}
          >
            <LuFilter />
            {t("comparison.label.filters")}
          </Button>
          <Button
            size="sm"
            variant="flat"
            color="primary"
            isDisabled={
              listState !== "ready" ||
              !visible.some(({ group }) => !group.isHidden && current?.data.get(group.id)?.size)
            }
            onPress={() => selectCandidates(result.groups)}
          >
            {t("comparison.review.selectPage")}
          </Button>
        </div>
      </div>
      {filters && (
        <div className="comparison-filters">
          <NumberInput
            min={1}
            size="sm"
            className="w-40"
            label={t("comparison.label.minMemberCount")}
            value={minMemberCount}
            onValueChange={(value) => {
              setMinMemberCount(Math.max(1, value || 2));
              setPage(1);
            }}
          />
          <Checkbox
            size="sm"
            isSelected={includeHidden}
            onValueChange={(value) => {
              setIncludeHidden(value);
              setPage(1);
            }}
          >
            {t("comparison.label.includeHidden")}
          </Checkbox>
          <small className="text-default-500">{t("comparison.hint.rerunAfterEdit")}</small>
        </div>
      )}
      <div className="comparison-scroll">
        {(listState === "error" || current?.error || resourceError) && (
          <div role="alert" className="comparison-load-error">
            {t("comparison.review.loadFailed")}
            <Button size="sm" variant="light" onPress={refresh}>
              <LuRefreshCw />
              {t("comparison.review.retry")}
            </Button>
          </div>
        )}
        {listState === "loading" ? (
          <div className="comparison-placeholder">
            <Spinner />
          </div>
        ) : (
          listState === "ready" &&
          (!visible.length ? (
            <p className="comparison-placeholder">{t("comparison.empty.noResults")}</p>
          ) : (
            <div className="comparison-board">
              {visible.map(({ group, review, open, rows, memberPage }) => (
                <ComparisonResultGroup
                  key={group.id}
                  plan={plan}
                  group={group}
                  review={review}
                  revision={revision}
                  scores={current?.data.get(group.id)}
                  resources={resources}
                  rows={rows}
                  expanded={open}
                  page={memberPage}
                  onExpand={() =>
                    setExpanded((old) => {
                      const next = new Set(old);
                      if (!next.delete(group.id)) next.add(group.id);
                      return next;
                    })
                  }
                  onPage={(value) => setMemberPages((old) => ({ ...old, [group.id]: value }))}
                  onManual={(id, checked) =>
                    setReviews((old) => updateSelection(old, group.id, [id], checked))
                  }
                  onKeeper={(id) => {
                    setReviews((old) => chooseKeeper(old, group.id, id));
                    setMemberPages((old) => ({ ...old, [group.id]: 1 }));
                  }}
                  onSelectCandidates={() => selectCandidates([group])}
                  onHide={() => hide(group)}
                  onRefresh={refresh}
                  onDelete={(id) => void deleteResources({ groupId: group.id, id })}
                />
              ))}
            </div>
          ))
        )}
        {pages > 1 && (
          <Pagination
            className="mx-auto my-3 w-fit"
            page={page}
            total={pages}
            onChange={setPage}
            size="sm"
            aria-label={t("comparison.review.groupPage")}
          />
        )}
      </div>
      <div className="comparison-selection-bar">
        <span role="status">{t("comparison.review.selected", { count: picked.length })}</span>
        <div>
          <Button
            size="sm"
            variant="light"
            isDisabled={!picked.length}
            onPress={() =>
              setReviews(
                (previous) =>
                  new Map(
                    [...previous].map(([id, group]) => [id, { ...group, selected: new Set() }]),
                  ),
              )
            }
          >
            {t("comparison.review.clear")}
          </Button>
          <Button
            size="sm"
            color="danger"
            isDisabled={!picked.length || listState !== "ready" || checking}
            onPress={() => void deleteResources()}
          >
            <LuTrash2 />
            {t("comparison.review.delete")}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function ComparisonResults({ plan }: { plan: Plan }) {
  return <Review key={plan.id} plan={plan} />;
}
