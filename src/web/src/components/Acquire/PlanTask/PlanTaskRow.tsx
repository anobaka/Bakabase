import AcquisitionAttentionTags from "@/components/Acquire/AcquisitionAttentionTags";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/bakaui";
import { DeleteOutlined } from "@ant-design/icons";
import type { PlanTask } from "./models";
import type { ReactNode } from "react";
import TaskRowCard from "./TaskRowCard";
import AcquisitionTiming from "../AcquisitionTiming";
import AcquisitionCreationOrigin from "../AcquisitionCreationOrigin";
import AcquisitionDownloadSources from "../AcquisitionDownloadSources";
import {
  acquisitionTaskStage,
  acquisitionStageLabel,
  acquisitionDownloadActivity,
} from "../taskStage";
import RuntimeOverviewSummary from "./RuntimeOverviewSummary";
import { currentTaskRuntime, type RuntimeOverview } from "./runtimeOverview";
import AcquisitionSizeEstimate, {
  type AcquisitionSizeEstimateValue,
} from "../AcquisitionSizeEstimate";

export default function PlanTaskRow({
  task,
  ownerMark,
  onOpen,
  overview,
  sizeEstimate,
  facts,
  onDelete,
}: {
  task: PlanTask;
  ownerMark?: ReactNode;
  onOpen: () => void;
  overview?: RuntimeOverview;
  sizeEstimate?: AcquisitionSizeEstimateValue;
  facts?: string[];
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const currentOverview = currentTaskRuntime(task, overview);
  const stage = acquisitionTaskStage(task, currentOverview);
  const downloadActivity = acquisitionDownloadActivity(task, currentOverview);
  return (
    <TaskRowCard
      ownerMark={ownerMark}
      id={task.id}
      title={task.title || task.resourceName || t("acquisition.tasks.untitled")}
      stage={stage}
      status={task.status}
      statusLabel={acquisitionStageLabel(t, task, currentOverview)}
      badges={
        <>
          <AcquisitionDownloadSources task={task} overview={overview} />
          <AcquisitionSizeEstimate estimate={sizeEstimate} />
        </>
      }
      actions={
        <>
          <Button
            size="sm"
            color={stage === "attention" ? "secondary" : "default"}
            variant="flat"
            onPress={onOpen}
          >
            {t(
              stage === "preparing"
                ? "acquisition.draft.complete"
                : stage === "attention"
                  ? "acquisition.plan.resolve"
                  : "acquisition.plan.open",
            )}
          </Button>
          {onDelete && (
            <Button
              size="sm"
              variant="light"
              color="danger"
              startContent={<DeleteOutlined aria-hidden />}
              aria-label={`${t("acquisition.actionbar.delete")} #${task.id}`}
              onPress={onDelete}
            >
              {t("acquisition.actionbar.delete")}
            </Button>
          )}
        </>
      }
    >
      <p className="text-sm text-default-500">
        {downloadActivity
          ? t(`acquisition.downloadActivity.${downloadActivity}Hint`)
          : task.builderId === "draft" && stage === "preparing"
            ? t("acquisition.draft.incomplete")
            : t(`acquisition.plan.phase.${task.phase}`, {
                defaultValue: t("acquisition.plan.phase.preparing"),
              })}{" "}
        · {t("acquisition.plan.revision", { revision: task.planRevision })}
      </p>
      <AcquisitionAttentionTags
        tags={currentOverview?.attentionTags ?? task.attentionTags}
        facts={facts}
        onReviewCleanup={onDelete}
      />
      <AcquisitionCreationOrigin origins={task.creationOrigins} compact />
      <RuntimeOverviewSummary overview={currentOverview} showSources={false} />
      <AcquisitionTiming task={task} />
    </TaskRowCard>
  );
}
