import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { OwnedTaskSummary } from "../mixedAcquisitionList";

import { summaryStage } from "../mixedAcquisitionList";
import TaskRowCard from "@/components/Acquire/PlanTask/TaskRowCard";
import { Button, Input } from "@/components/bakaui";
import { CatalogOwnerMark } from "@/features/management/ownedCatalog";
import { ownerClient } from "@/features/management/api";
import { parseServerTime } from "@/core/serverTime";
import {
  AcquisitionStatus,
  AcquisitionStatusLabel,
  AcquisitionWaitReasonLabel,
} from "@/sdk/constants";

export default function SyncedTaskRow({
  item,
  refresh,
}: {
  item: OwnedTaskSummary;
  refresh: () => void;
}) {
  const { task, owner } = item;
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState<{ title: string; revision: number }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [savedRevision, setSavedRevision] = useState<number>();
  const revision = task.editableTitleRevision;
  const pending = savedRevision != null && revision === savedRevision;
  const editable = item.canEdit && typeof revision === "number" && revision >= 0 && !pending;
  const stage = summaryStage(task);
  const status = AcquisitionStatusLabel[task.status];
  const wait =
    task.status === AcquisitionStatus.Waiting && task.waitReason != null
      ? AcquisitionWaitReasonLabel[task.waitReason]
      : undefined;
  async function save() {
    if (!draft || !editable || saving || draft.revision !== revision || !draft.title.trim()) return;
    setSaving(true);
    setError(false);
    try {
      await ownerClient(owner)("renameAcquisitionDraft", {
        id: task.id,
        body: { title: draft.title.trim(), expectedRevision: draft.revision },
      });
      setSavedRevision(draft.revision);
      setDraft(undefined);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
      refresh();
    }
  }
  const times = [
    ["createdAt", "acquisition.timing.created"],
    ["updatedAt", "acquisition.synced.updated"],
    ["completedAt", "acquisition.synced.finished"],
  ] as const;
  return (
    <TaskRowCard
      id={task.id}
      title={task.title?.trim() || t("acquisition.tasks.untitled")}
      ownerMark={<CatalogOwnerMark owner={owner} />}
      status={task.status}
      stage={stage}
      statusLabel={t(
        stage
          ? `acquisition.stage.${stage}`
          : status
            ? `status.${status.toLowerCase()}`
            : "common.state.unknown",
      )}
      actions={
        editable &&
        !draft && (
          <Button
            size="sm"
            variant="flat"
            onPress={() => {
              setError(false);
              setDraft({ title: task.title || "", revision: revision! });
            }}
          >
            {t("acquisition.synced.renameDraft")}
          </Button>
        )
      }
    >
      {wait && <p className="text-sm">{t(`workflow.waitReason.${wait}`)}</p>}
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-default-500">
        {times.map(([field, label]) => {
          const time = parseServerTime(task[field]);
          return (
            time && (
              <div key={field} className="flex gap-x-2">
                <dt>{t(label)}</dt>
                <dd>
                  <time dateTime={time.toISOString()}>
                    {time.toLocaleString(i18n.language === "cn" ? "zh-CN" : i18n.language)}
                  </time>
                </dd>
              </div>
            )
          );
        })}
      </dl>
      {draft && editable && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <Input
            className="max-w-sm"
            label={t("acquisition.plan.titleLabel")}
            maxLength={512}
            value={draft.title}
            onValueChange={(title) => setDraft({ ...draft, title })}
          />
          <Button
            size="sm"
            type="submit"
            color="primary"
            isDisabled={saving || !draft.title.trim() || draft.revision !== revision}
          >
            {t("common.action.save")}
          </Button>
          <Button
            size="sm"
            variant="light"
            isDisabled={saving}
            onPress={() => {
              setDraft(undefined);
              setError(false);
            }}
          >
            {t("common.action.cancel")}
          </Button>
        </form>
      )}
      {(error || (draft && editable && draft.revision !== revision)) && (
        <p role="alert" className="text-sm text-warning">
          {t("acquisition.synced.renameFailed")}
        </p>
      )}
      {pending && (
        <p role="status" className="text-xs text-default-500">
          {t("acquisition.synced.renamePending")}
        </p>
      )}
    </TaskRowCard>
  );
}
