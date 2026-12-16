import type { BakabaseAbstractionsModelsDomainPathMark } from "@/sdk/Api";
import type { DestroyableProps } from "@/components/bakaui/types";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { useResourceMarkImpact } from "./MarkConfigModal/hooks/useResourceMarkImpact";
import { MarkCleanupOption, ResourceCleanupConfirmation } from "./MarkCleanup";

import { Button, Modal, toast } from "@/components/bakaui";
import BApi from "@/sdk/BApi";
import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";

interface Props extends DestroyableProps {
  mark: BakabaseAbstractionsModelsDomainPathMark;
  onChanged: () => void;
}

const DeletePathMarkModal = ({ mark, onChanged, onDestroyed }: Props) => {
  const { t } = useTranslation();
  const [remove, setRemove] = useState(true);
  const [warning, setWarning] = useState(false);
  const [stage, setStage] = useState<"confirm" | "pending" | "done" | "restored">("confirm");
  const [syncError, setSyncError] = useState(false);
  const [starting, setStarting] = useState(false);
  const resource = mark.type === PathMarkType.Resource;
  const cleanupHint = resource
    ? "resourceRule.removeHint"
    : mark.type === PathMarkType.Property
      ? "pathMarkConfig.confirm.cleanupValuesHint"
      : "pathMarkConfig.confirm.cleanupLibraryHint";
  const impact = useResourceMarkImpact(stage === "confirm" && resource ? mark.id : undefined);

  useEffect(() => {
    if (stage !== "pending" || !mark.id) return;
    const id = mark.id;
    let active = true;
    let timeout: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const result = await BApi.pathMark.getPathMark(id, { showErrorToast: false });

        if (!active) return;
        if (!result.code && !result.data) {
          setStage("done");
          onChanged();

          return;
        }
        if (
          !result.code &&
          result.data &&
          !result.data.isDeleted &&
          result.data.syncStatus !== PathMarkSyncStatus.PendingDelete
        ) {
          setStage("restored");
          onChanged();

          return;
        }
        setSyncError(!!result.code || result.data?.syncStatus === PathMarkSyncStatus.Failed);
      } catch {
        if (!active) return;
        setSyncError(true);
      }
      if (active) timeout = setTimeout(check, 2000);
    };

    void check();

    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [mark.id, onChanged, stage]);

  const submit = async () => {
    try {
      const result = await BApi.pathMark.softDeletePathMark(mark.id!, { removeEffects: remove });

      if (result.code) throw new Error(result.message);
      setStage(remove ? "pending" : "done");
      onChanged();

      return true;
    } catch {
      toast.danger(t("pathMarkConfig.error.deleteMark"));
    }

    return false;
  };

  const counts = (
    <>
      {impact.data?.coverageKnown && (
        <p className="text-sm">
          {t("resourceRule.deleteCounts", {
            count: impact.data.retired.filter((row) => !row.protected).length,
            shared: impact.data.retired.filter((row) => row.protected).length,
          })}
        </p>
      )}
      {impact.data && !impact.data.coverageKnown && (
        <p className="text-sm">{t("resourceRule.deleteCoverageUnknown")}</p>
      )}
    </>
  );

  return (
    <Modal
      defaultVisible
      keepOpenOnFalse
      footer={{
        actions: stage === "confirm" ? ["cancel", "ok"] : ["ok"],
        cancelProps: { children: t("common.action.cancel"), color: "default" },
        okProps: {
          color: stage === "confirm" ? "danger" : "primary",
          children: t(stage === "confirm" ? "common.action.delete" : "common.action.close"),
        },
      }}
      title={t("pathMarkConfig.confirm.deleteMarkTitle")}
      onDestroyed={onDestroyed}
      onOk={async () => {
        if (stage !== "confirm") return true;
        if (remove && resource) setWarning(true);
        else await submit();

        return false;
      }}
    >
      <div className="flex flex-col gap-3">
        <p className="break-all font-mono text-sm">{mark.path}</p>
        {stage === "confirm" ? (
          <>
            <MarkCleanupOption checked={remove} type={mark.type} onChange={setRemove} />
            <p className="text-sm text-default-600">
              {t(remove ? cleanupHint : "resourceRule.keepAll")}
            </p>
            {resource && remove && counts}
            {resource && remove && impact.error && (
              <Button size="sm" variant="flat" onPress={impact.retry}>
                {t("resourceRule.retry")}
              </Button>
            )}
          </>
        ) : stage === "restored" ? (
          <p role="status">{t("pathMarkConfig.confirm.restored")}</p>
        ) : stage === "done" ? (
          <p role="status">
            {t(remove ? "resourceRule.deletedWithEffects" : "resourceRule.deletedOnly")}
          </p>
        ) : (
          <>
            <p role="status">
              {t(syncError ? "resourceRule.pendingUnknown" : "resourceRule.pendingDelete")}
            </p>
            <Button
              color="primary"
              isLoading={starting}
              size="sm"
              variant="flat"
              onPress={async () => {
                setStarting(true);
                try {
                  const res = await BApi.pathMark.startPathMarkSync([mark.id!]);

                  if (res.code) throw new Error(res.message);
                  setSyncError(false);
                } catch {
                  setSyncError(true);
                } finally {
                  setStarting(false);
                }
              }}
            >
              {t("pathMarkConfig.action.syncNow")}
            </Button>
          </>
        )}
      </div>
      {warning && (
        <ResourceCleanupConfirmation onClose={() => setWarning(false)} onConfirm={submit}>
          <p className="break-all font-mono text-xs text-default-500">{mark.path}</p>
          {counts}
        </ResourceCleanupConfirmation>
      )}
    </Modal>
  );
};

export default DeletePathMarkModal;
