import type { DestroyableProps } from "@/components/bakaui/types";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Modal, toast } from "@/components/bakaui";
import { extractErrorMessage } from "@/components/utils";
import BApi from "@/sdk/BApi";
import DeleteResourceConfirmContent from "./DeleteResourceConfirmContent";
import FailedRecordsConfirmation from "./FailedResourceRecordsConfirmation";
import {
  PathList,
  ReceiptIssues,
  type Review,
  type Item,
  type Issue,
} from "./ResourceDeletionPaths";

type Props = DestroyableProps & {
  ids: number[];
  comparisonGroups?: {
    planId: number;
    groupId: number;
    keeperResourceId: number;
    resourceIds: number[];
  }[];
  onSelectionChanged?: () => void;
  onDeleted: (ids: number[]) => void;
};

type Receipt = {
  removed: number;
  kept: number;
  failedIds: number[];
  issues: Issue[];
  recordOnlyTargets: Item[];
  recoveryPaths: string[];
  groupsChanged?: boolean;
  retryError?: string;
};

const failureReasons = new Set([
  "locked",
  "storageDenied",
  "storageUnavailable",
  "storageBoundary",
  "typeChanged",
  "unsafePath",
  "permissionDenied",
  "readOnly",
  "inUse",
  "directoryNotEmpty",
  "pendingShareDelete",
  "unsupported",
  "ioError",
]);
const keptReasons = new Set([
  "shared",
  "conflictingTypes",
  "typeChanged",
  "identityUnavailable",
  "unsafe",
]);
export default function ReviewedResourceDeleteModal({
  ids,
  onDeleted,
  onDestroyed,
  comparisonGroups,
  onSelectionChanged,
}: Props) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(true);
  const [remaining, setRemaining] = useState(() => [...new Set(ids)]);
  // Keep this confirmation bound to the selection that opened it, across host refreshes.
  const [originalGroups] = useState(() =>
    comparisonGroups?.map((group) => ({ ...group, resourceIds: [...group.resourceIds] })),
  );
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [review, setReview] = useState<Review>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [recordTargets, setRecordTargets] = useState<Item[]>();
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const retryReceipt = useRef<Receipt>();
  const guards = useMemo(() => {
    const selected = new Set(remaining);
    return originalGroups
      ?.map((group) => ({
        ...group,
        resourceIds: group.resourceIds.filter((id) => selected.has(id)),
      }))
      .filter((group) => group.resourceIds.length);
  }, [originalGroups, remaining]);

  function changedGroup() {
    onSelectionChanged?.();
    if (retryReceipt.current) {
      // A successful sibling can dissolve a group or remove its keeper.
      // Preserve the receipt when the original selection is no longer valid.
      setReceipt({ ...retryReceipt.current, groupsChanged: true, retryError: undefined });
      retryReceipt.current = undefined;
    } else {
      toast.warning(t("resource.deleteReview.selectionChanged"));
      setVisible(false);
    }
  }
  function reload() {
    setReview(undefined);
    setAttempt((n) => n + 1);
  }

  useEffect(() => {
    if (!visible || receipt) return;
    const controller = new AbortController();
    setLoadError(null);
    BApi.resource
      .previewResourceDeletion(
        { ids: remaining, deleteFiles: false, comparisonGroups: guards },
        { signal: controller.signal, showErrorToast: false },
      )
      .then((response) => {
        if (controller.signal.aborted) return;
        if (response.code || !response.data) throw new Error(response.message);
        if (response.data.selectionChanged) {
          changedGroup();
          return;
        }
        if (!response.data.directFileRevision) setDeleteFiles(false);
        setReview(response.data);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        const message = extractErrorMessage(error);
        if (retryReceipt.current) {
          setReceipt({
            ...retryReceipt.current,
            retryError: [t("resource.deleteReview.failedPreview"), message]
              .filter(Boolean)
              .join(" "),
          });
          retryReceipt.current = undefined;
        } else setLoadError(message);
      });
    return () => controller.abort();
  }, [visible, receipt, remaining, guards, attempt]);

  const revision = deleteFiles ? review?.directFileRevision : review?.revision;
  async function confirm() {
    if (receipt) {
      if (receipt.failedIds.length && !receipt.groupsChanged) {
        retryReceipt.current = receipt;
        setRemaining(receipt.failedIds);
        setReceipt(undefined);
        setNotice("");
        reload();
      }
      return false;
    }
    if (!review || !revision || inFlight.current) return false;
    inFlight.current = true;
    setSubmitting(true);
    try {
      const response = await BApi.resource.applyReviewedResourceDeletion(
        { ids: remaining, deleteFiles, comparisonGroups: guards, revision },
        { showErrorToast: false },
      );
      if (response.code || !response.data) throw new Error(response.message);
      const outcome = response.data;
      if (outcome.selectionChanged) {
        changedGroup();
        return false;
      }
      if (outcome.reviewChanged) {
        setNotice(t("resource.deleteReview.changed"));
        reload();
        return false;
      }
      const deletedIds = outcome.deletedIds ?? [];
      const failedIds = outcome.failedIds ?? [];
      const keptFiles = outcome.keptFiles ?? [];
      const recoveryPaths = outcome.recoveryPaths ?? [];
      if (deletedIds.length) onDeleted(deletedIds);
      if (keptFiles.length || failedIds.length || recoveryPaths.length) {
        const records = new Map(review.items.map((item) => [item.id, item]));
        const failures = new Map(outcome.failedItems?.map((failure) => [failure.id, failure]));
        const issues: Issue[] = keptFiles.map((item) => ({
          item,
          reasonKey:
            "resource.deleteReview.keep." +
            (item.reason && keptReasons.has(item.reason) ? item.reason : "unsafe"),
        }));
        const recordOnlyTargets: Item[] = [];
        for (const id of failedIds) {
          const item = records.get(id) ?? { id, action: "failed" };
          const failure = failures.get(id);
          if (
            deleteFiles &&
            records.has(id) &&
            item.action === "record" &&
            failure?.reason !== "locked"
          )
            recordOnlyTargets.push(item);
          const cause =
            failure && failureReasons.has(failure.reason)
              ? failure.reason
              : item.action === "locked"
                ? "locked"
                : "unknown";
          issues.push({ item, reasonKey: "resource.deleteReview.failure." + cause, failure });
        }
        retryReceipt.current = undefined;
        setReceipt({
          removed: deletedIds.length,
          kept: keptFiles.length,
          failedIds,
          issues,
          recordOnlyTargets,
          recoveryPaths,
        });
        return false;
      }
      toast.success(t("resource.deleteReview.deleted", { count: deletedIds.length }));
      setVisible(false);
      return true;
    } catch (error) {
      setNotice(
        [t("resource.deleteReview.notConfirmed"), extractErrorMessage(error)]
          .filter(Boolean)
          .join(" "),
      );
      reload();
      return false;
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  function recordsRemoved(removed: number[], skipped: Issue[]) {
    onDeleted(removed);
    toast.success(t("resource.deleteReview.recordsOnlyDone", { count: removed.length }));
    if (!receipt) return;
    const done = new Set(removed);
    const excluded = new Map(skipped.map((issue) => [issue.item.id, issue]));
    const outstanding = receipt.failedIds.filter((id) => !done.has(id));
    if (!outstanding.length && !receipt.kept && !receipt.recoveryPaths.length) {
      setVisible(false);
      return;
    }
    setReceipt({
      ...receipt,
      removed: receipt.removed + removed.length,
      failedIds: outstanding,
      issues: receipt.issues
        .filter((issue) => !done.has(issue.item.id))
        .map((issue) => excluded.get(issue.item.id) ?? issue),
      recordOnlyTargets: receipt.recordOnlyTargets.filter(
        (item) => !done.has(item.id) && !excluded.has(item.id),
      ),
    });
  }

  const unsupported = !!review && !review.directFileRevision;
  const close = () => {
    if (!inFlight.current) setVisible(false);
  };
  return (
    <>
      <Modal
        size="5xl"
        classNames={{
          base: "w-[calc(100%-1rem)] max-h-[calc(100dvh-1rem)] sm:w-[calc(100%-3rem)] sm:max-h-[88dvh]",
          body: "min-w-0 px-4 sm:px-6",
        }}
        visible={visible}
        onClose={close}
        hideCloseButton={submitting}
        isDismissable={!submitting}
        isKeyboardDismissDisabled={submitting}
        keepOpenOnFalse
        onDestroyed={onDestroyed}
        title={
          receipt
            ? t("resource.deleteReview.result")
            : t("resource.contextMenu.deleteCountResources", { count: remaining.length })
        }
        onOk={confirm}
        footer={{
          actions:
            receipt && (!receipt.failedIds.length || receipt.groupsChanged)
              ? ["cancel"]
              : ["cancel", "ok"],
          cancelProps: {
            isDisabled: submitting,
            children: receipt?.groupsChanged
              ? t("resource.deleteReview.returnToResults")
              : undefined,
          },
          okProps: {
            color: receipt ? "primary" : "danger",
            children: t(
              receipt
                ? deleteFiles
                  ? "resource.deleteReview.retryFileDeletion"
                  : "resource.deleteReview.reviewFailed"
                : submitting
                  ? "resource.deleteReview.applying"
                  : "common.action.delete",
            ),
            isDisabled:
              submitting ||
              (!receipt && (!revision || !review?.items.some((item) => item.action !== "locked"))),
          },
        }}
      >
        {receipt ? (
          <>
            <div role="status" className="space-y-1 text-sm">
              {receipt.removed > 0 && (
                <p>{t("resource.deleteReview.deleted", { count: receipt.removed })}</p>
              )}
              {receipt.kept > 0 && (
                <p>{t("resource.deleteReview.kept", { count: receipt.kept })}</p>
              )}
              {receipt.failedIds.length > 0 && (
                <p className="text-warning">
                  {t("resource.deleteReview.failed", { count: receipt.failedIds.length })}
                </p>
              )}
            </div>
            {receipt.recordOnlyTargets.length > 0 && (
              <Button
                className="w-fit"
                size="sm"
                variant="bordered"
                onPress={() => setRecordTargets(receipt.recordOnlyTargets)}
              >
                {t("resource.deleteReview.recordsOnlyTitle")}
              </Button>
            )}
            {receipt.retryError && (
              <p role="alert" className="text-sm text-warning">
                {receipt.retryError}
              </p>
            )}
            {receipt.groupsChanged && (
              <p role="alert" className="text-sm text-warning">
                {t("resource.deleteReview.retryGroupChanged")}
              </p>
            )}
            {receipt.recoveryPaths.length > 0 && (
              <div className="rounded-lg border border-warning px-3 py-2 text-sm">
                <p>{t("resource.deleteReview.recovery")}</p>
                <ul>
                  {receipt.recoveryPaths.map((path) => (
                    <li className="select-text [overflow-wrap:anywhere]" key={path}>
                      {path}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {receipt.issues.length > 0 && <ReceiptIssues issues={receipt.issues} />}
          </>
        ) : (
          <DeleteResourceConfirmContent
            deleteFiles={deleteFiles}
            isDisabled={submitting || unsupported}
            onDeleteFilesChange={setDeleteFiles}
          >
            {unsupported && (
              <p className="mt-2 text-sm text-default-500">
                {t("resource.deleteReview.unsupported")}
              </p>
            )}
            {notice && (
              <p role="alert" className="mt-2 text-sm text-warning">
                {notice}
              </p>
            )}
            {review ? (
              <PathList items={review.items} confirmation />
            ) : (
              <div role="status" className="mt-3 text-sm">
                {t(
                  loadError !== null
                    ? "resource.deleteReview.failedPreview"
                    : "resource.deleteReview.loading",
                )}
                {loadError && <span> {loadError}</span>}
                {loadError !== null && (
                  <Button size="sm" variant="light" onPress={reload}>
                    {t("common.action.retry")}
                  </Button>
                )}
              </div>
            )}
          </DeleteResourceConfirmContent>
        )}
      </Modal>
      {recordTargets && (
        <FailedRecordsConfirmation
          targets={recordTargets}
          onRemoved={recordsRemoved}
          onClose={() => setRecordTargets(undefined)}
        />
      )}
    </>
  );
}
