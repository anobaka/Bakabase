import type { MutableRefObject } from "react";
import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { ResourceSliceProps } from "./types";

import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  ApartmentOutlined,
  HistoryOutlined,
  PushpinOutlined,
  StopOutlined,
  SwapOutlined,
} from "@ant-design/icons";
import moment from "moment";

import HealthScoreDiagnosisModal from "@/components/Resource/components/HealthScoreDiagnosisModal";
import HealthScoreBadge from "@/components/HealthScoreBadge";
import ResourceSourceIcon from "@/components/Resource/components/ResourceSourceIcon";
import { getKnownMoveBlockReason } from "@/components/Resource/resourceMoveEligibility";
import { useMoveReasonText } from "@/components/ResourceMovePanel/messages";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { Chip, Tooltip } from "@/components/bakaui";
import { useResourceOwner } from "@/features/management/resourceContext";
import { ResourceSource, ResourceStatus, ResourceTag } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";
import { useResourceMovePanelStore } from "@/stores/resourceMovePanel";
import { useResourceEntityShallowSlice } from "@/stores/resourceEntities";
import {
  ResourceEngagementBadges,
  ResourceLikeActionButton,
} from "./ResourceEngagementSlices";

type Props = ResourceSliceProps & {
  pendingMoveSource: boolean;
  moveLocked: boolean;
  enableEngagement: boolean;
  likeWritesRef: MutableRefObject<Promise<void>>;
};

/**
 * Top-left cover badge cluster: status, playedAt, resource ID, health score, external sources,
 * move hints, and the independently-memoized `ResourceEngagementBadges` slice.
 */
const ResourceCoverBadges = React.memo(function ResourceCoverBadges({
  resourceKey,
  fallbackResource,
  pendingMoveSource,
  moveLocked,
  enableEngagement,
  likeWritesRef,
}: Props) {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const owner = useResourceOwner();
  const isRemoteOwner = !!owner && !owner.isLocal;
  const moveReasonText = useMoveReasonText();

  const movePanelEnabled = useResourceMovePanelStore(
    (state) => !isRemoteOwner && state.panelEnabled,
  );
  const displayResourceId = useUiOptionsStore((s) => s.data?.resource?.displayResourceId);
  const hideHealthScore = useUiOptionsStore((s) => s.data?.resource?.hideHealthScore);

  const slice = useResourceEntityShallowSlice(resourceKey, fallbackResource, (r) => ({
    id: r?.id,
    path: r?.path,
    hasLocalPath: r?.hasLocalPath,
    filesMissing: r?.filesMissing,
    status: r?.status,
    tags: r?.tags,
    playedAt: r?.playedAt,
    healthScore: r?.healthScore,
    sourceLinks: r?.sourceLinks,
  }));

  const moveBlockReason = useMemo(
    () =>
      slice.id != null
        ? getKnownMoveBlockReason({
            id: slice.id,
            path: slice.path,
            hasLocalPath: !!slice.hasLocalPath,
            filesMissing: slice.filesMissing,
            status: slice.status,
          } as ResourceModel)
        : undefined,
    [slice.id, slice.path, slice.hasLocalPath, slice.filesMissing, slice.status],
  );

  const externalSources = useMemo(
    () => [
      ...new Set(
        slice.sourceLinks
          ?.map((link) => link.source)
          .filter((source) => source !== ResourceSource.PathMark),
      ),
    ],
    [slice.sourceLinks],
  );

  if (slice.id == null) return null;

  const tags = slice.tags ?? [];

  return (
    <div className="resource-cover-badges">
      {pendingMoveSource && !moveLocked && (
        <Tooltip content={t<string>("resource.pendingMove.description")}>
          <Chip
            color="warning"
            radius="sm"
            size="sm"
            startContent={<SwapOutlined />}
            variant="solid"
          >
            {t<string>("resource.pendingMove.label")}
          </Chip>
        </Tooltip>
      )}
      {movePanelEnabled && moveBlockReason && (
        <Tooltip content={moveReasonText(moveBlockReason)}>
          <span
            aria-label={moveReasonText(moveBlockReason)}
            className="inline-flex items-center justify-center w-6 h-6 rounded bg-default-100/90 text-warning"
            title={moveReasonText(moveBlockReason)}
          >
            <StopOutlined />
          </span>
        </Tooltip>
      )}
      {!slice.hasLocalPath && (
        <Tooltip content={t<string>("resource.tip.notMaterialized")}>
          <Chip color="primary" radius={"sm"} size={"sm"} variant={"flat"}>
            {t<string>("resource.label.notMaterialized")}
          </Chip>
        </Tooltip>
      )}
      {tags.includes(ResourceTag.Pinned) && <PushpinOutlined />}
      {tags.includes(ResourceTag.IsParent) && (
        <Tooltip content={t<string>("resource.tip.isParentResource")}>
          <ApartmentOutlined className={""} />
        </Tooltip>
      )}
      {slice.status === ResourceStatus.Absent && (
        <Chip color="danger" radius={"sm"} size={"sm"} variant={"flat"}>
          {t(
            slice.hasLocalPath &&
              slice.sourceLinks?.length &&
              slice.sourceLinks.every((link) => link.source === ResourceSource.PathMark)
              ? "resource.label.filesMissing"
              : "enum.resourceStatus.absent",
          )}
        </Chip>
      )}
      {slice.status === ResourceStatus.Unavailable && (
        <Chip color="warning" radius={"sm"} size={"sm"} variant={"flat"}>
          {t("enum.resourceStatus.unavailable")}
        </Chip>
      )}
      {slice.playedAt && (
        <Chip
          className="resource-played-at whitespace-break-spaces h-auto"
          radius={"sm"}
          size={"sm"}
          variant={"flat"}
        >
          <div className={"flex items-center gap-1"}>
            <HistoryOutlined />
            {(() => {
              const playedMoment = moment(slice.playedAt);
              const now = moment();
              const diffMinutes = now.diff(playedMoment, "minutes");
              const diffHours = now.diff(playedMoment, "hours");
              const diffDays = now.diff(playedMoment, "days");

              if (diffMinutes < 1) {
                return t("resource.label.playedJustNow");
              } else if (diffMinutes < 60) {
                return t("resource.label.playedMinutesAgo", { n: diffMinutes });
              } else if (diffHours < 24) {
                return t("resource.label.playedHoursAgo", { n: diffHours });
              } else {
                return t("resource.label.playedDaysAgo", { n: diffDays });
              }
            })()}
          </div>
        </Chip>
      )}
      {displayResourceId && (
        <Tooltip content={t<string>("resource.label.resourceId")}>
          <Chip radius={"sm"} size={"sm"} variant={"flat"}>
            {slice.id}
          </Chip>
        </Tooltip>
      )}
      {slice.healthScore != null && !hideHealthScore && (
        <Tooltip
          content={t<string>("healthScore.label.scoreTip", { score: slice.healthScore })}
        >
          <HealthScoreBadge
            score={slice.healthScore}
            onClick={(e) => {
              e.stopPropagation();
              createPortal(HealthScoreDiagnosisModal, { resourceId: slice.id! });
            }}
          />
        </Tooltip>
      )}
      {externalSources.map((source) => (
        <span
          key={source}
          className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-black/60 text-sm text-white [&_img]:h-3.5"
        >
          <ResourceSourceIcon source={source} />
        </span>
      ))}
      {enableEngagement && (
        <>
          <ResourceEngagementBadges
            fallbackResource={fallbackResource}
            likeWritesRef={likeWritesRef}
            resourceKey={resourceKey}
          />
          <ResourceLikeActionButton
            fallbackResource={fallbackResource}
            likeWritesRef={likeWritesRef}
            resourceKey={resourceKey}
          />
        </>
      )}
    </div>
  );
});

ResourceCoverBadges.displayName = "ResourceCoverBadges";

export default ResourceCoverBadges;
