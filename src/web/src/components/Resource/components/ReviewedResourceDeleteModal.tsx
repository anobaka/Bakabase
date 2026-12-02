import type { DestroyableProps } from "@/components/bakaui/types";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Modal, Pagination, toast } from "@/components/bakaui";
import { extractErrorMessage } from "@/components/utils";
import BApi from "@/sdk/BApi";
import DeleteResourceConfirmContent from "./DeleteResourceConfirmContent";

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

type Review = NonNullable<
  Awaited<ReturnType<typeof BApi.resource.previewResourceDeletion>>["data"]
>;
type Item = Review["items"][number];
type Receipt = {
  removed: number;
  kept: number;
  failedIds: number[];
  issues: Item[];
  recoveryPaths: string[];
};
const pageSize = 25;

function PathList({ items }: { items: Item[] }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const pages = Math.ceil(items.length / pageSize);
  return (
    <section className="mt-4 min-w-0">
      <h3 className="mb-2 text-sm font-medium">{t("resource.deleteReview.paths")}</h3>
      <ul className="max-h-[50dvh] min-w-0 overflow-y-auto rounded-lg border border-divider px-3 sm:max-h-[56dvh]">
        {items.slice((page - 1) * pageSize, page * pageSize).map((item) => {
          let message: string | undefined;
          if (item.action === "keep")
            message = "resource.deleteReview.keep." + (item.reason || "unsafe");
          else if (item.action === "locked" || item.action === "absent")
            message = "resource.deleteReview." + item.action;
          else if (item.action === "failed") message = "resource.deleteReview.retainedRecord";
          return (
            <li
              key={item.id}
              className="min-w-0 border-b border-divider py-2 text-sm last:border-none"
            >
              <p
                className="select-text whitespace-pre-wrap leading-5 [overflow-wrap:anywhere]"
                dir="auto"
              >
                {item.path || t("resource.deleteReview.noPath", { id: item.id })}
              </p>
              {message && <p className="mt-1 text-xs text-warning">{t(message)}</p>}
            </li>
          );
        })}
      </ul>
      {pages > 1 && (
        <Pagination className="mt-2" page={page} total={pages} size="sm" onChange={setPage} />
      )}
    </section>
  );
}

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
  const [attempt, setAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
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
    toast.warning(t("resource.deleteReview.selectionChanged"));
    onSelectionChanged?.();
    setVisible(false);
  }
  function reload() {
    setReview(undefined);
    setAttempt((n) => n + 1);
  }

  useEffect(() => {
    if (!visible || receipt) return;
    const controller = new AbortController();
    setLoadFailed(false);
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
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      });
    return () => controller.abort();
  }, [visible, receipt, remaining, guards, attempt]);

  const revision = deleteFiles ? review?.directFileRevision : review?.revision;
  async function confirm() {
    if (receipt) {
      if (receipt.failedIds.length) {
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
        return true;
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
        const failed = new Set(failedIds);
        const unresolved = review.items
          .filter((item) => failed.has(item.id))
          .map((item) => ({ ...item, action: item.action === "locked" ? "locked" : "failed" }));
        setReceipt({
          removed: deletedIds.length,
          kept: keptFiles.length,
          failedIds,
          issues: [...keptFiles, ...unresolved],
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

  const unsupported = !!review && !review.directFileRevision;
  const close = () => {
    if (!inFlight.current) setVisible(false);
  };
  return (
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
        actions: receipt && !receipt.failedIds.length ? ["cancel"] : ["cancel", "ok"],
        cancelProps: { isDisabled: submitting },
        okProps: {
          color: receipt ? "primary" : "danger",
          children: t(
            receipt
              ? "resource.deleteReview.reviewFailed"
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
            <p>{t("resource.deleteReview.deleted", { count: receipt.removed })}</p>
            {receipt.kept > 0 && <p>{t("resource.deleteReview.kept", { count: receipt.kept })}</p>}
            {receipt.failedIds.length > 0 && (
              <p className="text-warning">
                {t("resource.deleteReview.failed", { count: receipt.failedIds.length })}
              </p>
            )}
          </div>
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
          {receipt.issues.length > 0 && <PathList items={receipt.issues} />}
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
            <PathList items={review.items} />
          ) : (
            <div role="status" className="mt-3 text-sm">
              {t(
                loadFailed
                  ? "resource.deleteReview.failedPreview"
                  : "resource.deleteReview.loading",
              )}
              {loadFailed && (
                <Button size="sm" variant="light" onPress={reload}>
                  {t("common.action.retry")}
                </Button>
              )}
            </div>
          )}
        </DeleteResourceConfirmContent>
      )}
    </Modal>
  );
}
