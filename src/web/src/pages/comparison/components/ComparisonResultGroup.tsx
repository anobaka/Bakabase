import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { Group, GroupReview, Plan } from "./reviewSelection";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuCheck, LuChevronDown, LuChevronUp, LuEye, LuEyeOff, LuNetwork } from "react-icons/lu";
import { Button, Checkbox, Pagination } from "@/components/bakaui";
import { humanFileSize } from "@/components/utils";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import ResourceDetailModal from "@/components/Resource/components/DetailModal";
import ResourceContextMenu from "@/components/Resource/components/ContextMenu";
import ResourceCover from "@/components/Resource/components/ResourceCover";
import HealthScoreBadge from "@/components/HealthScoreBadge";
import PreferenceBadge from "@/components/PreferenceBadge";
import PlayControl, { type PlayControlRef } from "@/components/Resource/components/PlayControl";
import { ResourceCardPlaybackButton } from "@/components/Resource/components/PlayControl/PlaybackButtons";
import ComparisonNetworkGraph from "./ComparisonNetworkGraph";
import ComparisonMatchDetails from "./ComparisonMatchDetails";

export const memberPageSize = 50;
export const compactGroupSize = 3;

interface Props {
  plan: Plan;
  group: Group;
  review: GroupReview;
  revision: number;
  scores?: Map<number, number>;
  resources: ReadonlyMap<number, ResourceModel>;
  expanded: boolean;
  page: number;
  rows: number[];
  onExpand: () => void;
  onPage: (page: number) => void;
  onManual: (id: number, checked: boolean) => void;
  onKeeper: (id: number) => void;
  onSelectCandidates: () => void;
  onSelectAll: () => void;
  onHide: () => Promise<void>;
  onRefresh: () => void;
  onDelete: (id: number) => void;
}

function ResourcePreview({ item, onRefresh }: { item: ResourceModel; onRefresh: () => void }) {
  const { createPortal } = useBakabaseContext();
  const playback = useRef<PlayControlRef>(null);
  return (
    <div
      className="comparison-cover group/cover"
      onPointerEnter={() => playback.current?.triggerDiscovery()}
    >
      <ResourceCover
        resource={item}
        showBiggerOnHover={false}
        disableMediaPreviewer
        disableCarousel
        onClick={() =>
          createPortal(ResourceDetailModal, {
            id: item.id,
            initialResource: item,
            onRemoved: onRefresh,
            onDestroyed: onRefresh,
          })
        }
      />
      {item.hasLocalPath && (
        <PlayControl ref={playback} resource={item} PortalComponent={ResourceCardPlaybackButton} />
      )}
    </div>
  );
}

export default function ComparisonResultGroup({
  plan,
  group,
  review,
  revision,
  scores,
  resources,
  expanded,
  rows,
  page,
  onExpand,
  onPage,
  onManual,
  onKeeper,
  onSelectCandidates,
  onSelectAll,
  onHide,
  onRefresh,
  onDelete,
}: Props) {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [graph, setGraph] = useState(false);
  const [pairId, setPairId] = useState<number>();
  const [hiding, setHiding] = useState(false);
  const large = review.members.length > compactGroupSize;
  const titleOf = (id: number) => {
    const item = resources.get(id);
    return item?.displayName || item?.fileName || "#" + id;
  };
  const members = useMemo(
    () => new Map(group.members?.map((member) => [member.resourceId, member])),
    [group.members],
  );
  const count = review.members.length;
  return (
    <section
      className="comparison-group"
      data-group-id={group.id}
      data-large={large}
      data-hidden={group.isHidden}
      aria-label={titleOf(review.keeper)}
    >
      <header className="comparison-group-heading">
        <div className="comparison-group-title">
          <strong title={titleOf(review.keeper)}>{titleOf(review.keeper)}</strong>
          <span>
            {t("comparison.review.items", { count })}
            {review.selected.size > 0 &&
              " · " + t("comparison.review.selected", { count: review.selected.size })}
          </span>
        </div>
        <div className="comparison-group-tools">
          <Button
            size="sm"
            variant="light"
            isDisabled={group.isHidden || !scores?.size}
            onPress={onSelectCandidates}
          >
            {t("comparison.review.selectGroup")}
          </Button>
          <Button size="sm" variant="light" isDisabled={group.isHidden} onPress={onSelectAll}>
            {t("comparison.review.selectAll")}
          </Button>
          <Button
            size="sm"
            isIconOnly
            variant="light"
            title={t("comparison.action.viewNetworkGraph")}
            aria-label={t("comparison.action.viewNetworkGraph")}
            onPress={() => setGraph(true)}
          >
            <LuNetwork />
          </Button>
          <Button
            size="sm"
            isIconOnly
            variant="light"
            isDisabled={hiding}
            aria-label={t(
              group.isHidden ? "comparison.action.unhideGroup" : "comparison.action.hideGroup",
            )}
            title={t(
              group.isHidden ? "comparison.action.unhideGroup" : "comparison.action.hideGroup",
            )}
            onPress={async () => {
              setHiding(true);
              try {
                await onHide();
              } finally {
                setHiding(false);
              }
            }}
          >
            {group.isHidden ? <LuEye /> : <LuEyeOff />}
          </Button>
          {large && (
            <Button
              size="sm"
              variant="light"
              isIconOnly
              aria-expanded={expanded}
              aria-label={t(expanded ? "comparison.review.collapse" : "comparison.review.expand", {
                count,
              })}
              onPress={onExpand}
            >
              {expanded ? <LuChevronUp /> : <LuChevronDown />}
            </Button>
          )}
        </div>
      </header>
      {expanded && (
        <>
          {rows.map((id) => {
            const item = resources.get(id);
            const member = members.get(id);
            const keeper = id === review.keeper;
            const score = scores?.get(id);
            const size = member?.sizeBytes;
            const row = (
              <div
                key={id}
                className="comparison-resource-row"
                data-resource-id={id}
                data-selected={review.selected.has(id)}
              >
                <Checkbox
                  size="sm"
                  aria-label={t("comparison.review.selectResource", { name: titleOf(id) })}
                  isSelected={review.selected.has(id)}
                  isDisabled={group.isHidden || !item}
                  onValueChange={(checked) => onManual(id, checked)}
                />
                {item ? (
                  <ResourcePreview item={item} onRefresh={onRefresh} />
                ) : (
                  <span className="comparison-cover" aria-hidden />
                )}
                <div className="comparison-resource-name">
                  <Button
                    size="sm"
                    variant="light"
                    className="comparison-title-button"
                    isDisabled={!item}
                    title={titleOf(id)}
                    onPress={() =>
                      createPortal(ResourceDetailModal, {
                        id,
                        initialResource: item,
                        onRemoved: onRefresh,
                        onDestroyed: onRefresh,
                      })
                    }
                  >
                    {titleOf(id)}
                  </Button>
                  {item?.path && <span title={item.path}>{item.path}</span>}
                  <small className="flex flex-wrap items-center gap-1.5">
                    <span>
                      {size == null ? t("comparison.review.sizeUnknown") : humanFileSize(size)}
                      {member?.preferenceScore != null &&
                        " · " +
                          t("comparison.review.preferenceScore", {
                            score: +member.preferenceScore.toFixed(1),
                          })}
                    </span>
                    {item?.healthScore != null && (
                      <HealthScoreBadge score={item.healthScore} size="sm" />
                    )}
                    {item?.preferenceTier != null && (
                      <PreferenceBadge
                        dismissed={item.preferenceDismissed}
                        mode="precise"
                        score={item.preferenceScore}
                        showLow
                        size="sm"
                        tier={item.preferenceTier}
                      />
                    )}
                    {item?.preferenceInnerDivergence && (
                      <span className="text-warning">{t("preference.badge.innerDivergence")}</span>
                    )}
                  </small>
                </div>
                <div className="comparison-row-decisions">
                  {keeper ? (
                    <span className="comparison-keeper">
                      <LuCheck />
                      {t(
                        member?.isSuggestedPrimary
                          ? "comparison.review.suggestedKeeper"
                          : "comparison.review.keeper",
                      )}
                    </span>
                  ) : (
                    <>
                      {score !== undefined ? (
                        <Button
                          size="sm"
                          variant="light"
                          className="comparison-score"
                          aria-label={t("comparison.review.inspectScore", {
                            name: titleOf(id),
                            score: +score.toFixed(1),
                          })}
                          onPress={() => setPairId(id)}
                        >
                          {t("comparison.review.direct", { score: +score.toFixed(1) })}
                        </Button>
                      ) : (
                        <span>{scores ? t("comparison.review.indirect") : "—"}</span>
                      )}
                      <Button
                        size="sm"
                        variant="light"
                        isDisabled={group.isHidden || !item}
                        onPress={() => onKeeper(id)}
                      >
                        {t("comparison.review.setKeeper")}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
            return item ? (
              <ResourceContextMenu
                key={id}
                contextResource={item}
                selectedResources={[item]}
                selectedResourceIds={[id]}
                deleteDisabled={group.isHidden}
                onDeleteRequested={() => onDelete(id)}
                onSelectedResourcesChanged={onRefresh}
                onResourcesDeleted={onRefresh}
              >
                {row}
              </ResourceContextMenu>
            ) : (
              row
            );
          })}
          {count > memberPageSize && (
            <Pagination
              size="sm"
              total={Math.ceil(count / memberPageSize)}
              page={page}
              onChange={onPage}
              aria-label={t("comparison.review.memberPage")}
            />
          )}
        </>
      )}
      {graph && (
        <ComparisonNetworkGraph
          isOpen
          groupId={group.id}
          planId={plan.id}
          onClose={() => setGraph(false)}
        />
      )}
      {pairId !== undefined && pairId !== review.keeper && members.has(pairId) && (
        <ComparisonMatchDetails
          key={review.keeper + "/" + pairId}
          plan={plan}
          groupId={group.id}
          keeper={review.keeper}
          resourceId={pairId}
          revision={revision}
          names={new Map([review.keeper, pairId].map((id) => [id, titleOf(id)]))}
          onClose={() => setPairId(undefined)}
        />
      )}
    </section>
  );
}
