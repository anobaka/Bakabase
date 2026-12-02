import type { DestroyableProps } from "@/components/bakaui/types";

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Modal, Pagination, toast } from "@/components/bakaui";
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
const pageSize = 25;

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
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [review, setReview] = useState<Review>();
  const [failedReview, setFailedReview] = useState<Review>();
  const [attempt, setAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [recoveryPaths, setRecoveryPaths] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [page, setPage] = useState(1);

  const guards = useMemo(() => {
    if (!comparisonGroups) return undefined;
    const pendingIds = new Set(remaining);
    return comparisonGroups
      .map((group) => ({
        ...group,
        resourceIds: group.resourceIds.filter((id) => pendingIds.has(id)),
      }))
      .filter((group) => group.resourceIds.length);
  }, [comparisonGroups, remaining]);
  const changedGroup = () => {
    toast.warning(t("resource.deleteReview.selectionChanged"));
    onSelectionChanged?.();
    setVisible(false);
  };

  useEffect(() => {
    // Show the paths and recovery locations until the user acknowledges a partial operation.
    // A refresh can dissolve a group as soon as a successful sibling has been removed.
    if (failedReview) return;
    const controller = new AbortController();
    setReview(undefined);
    setPage(1);
    setLoadFailed(false);
    BApi.resource
      .previewResourceDeletion(
        { ids: remaining, deleteFiles, comparisonGroups: guards },
        { signal: controller.signal, showErrorToast: false },
      )
      .then((response) => {
        if (controller.signal.aborted) return;
        if (response.code || !response.data) throw new Error();
        if (response.data.selectionChanged) {
          changedGroup();
          return;
        }
        setReview(response.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      });
    return () => controller.abort();
  }, [remaining, deleteFiles, guards, attempt, failedReview]);

  const refresh = () => {
    setFailedReview(undefined);
    setReview(undefined);
    setAttempt((n) => n + 1);
  };
  const apply = async () => {
    if (!review?.revision || submitting) return false;
    setSubmitting(true);
    try {
      const response = await BApi.resource.applyReviewedResourceDeletion(
        {
          ids: remaining,
          deleteFiles,
          comparisonGroups: guards,
          revision: review.revision,
        },
        { showErrorToast: false },
      );
      if (response.code || !response.data) throw new Error();
      const { reviewChanged, deletedIds, failedIds } = response.data;
      const recovered = response.data.recoveryPaths ?? [];
      if (recovered.length) setRecoveryPaths((old) => [...new Set([...old, ...recovered])]);
      if (response.data.selectionChanged) {
        changedGroup();
        return true;
      }
      if (reviewChanged) {
        setNotice(t("resource.deleteReview.changed"));
        refresh();
        return false;
      }
      if (deletedIds?.length) {
        onDeleted(deletedIds);
        toast.success(t("resource.deleteReview.deleted", { count: deletedIds.length }));
      }
      if (failedIds?.length) {
        const failed = new Set(failedIds);
        setFailedReview({ ...review, items: review.items.filter((item) => failed.has(item.id)) });
        setNotice(t("resource.deleteReview.failed", { count: failedIds.length }));
        setReview(undefined);
        setRemaining(failedIds);
        return false;
      }
      return true;
    } catch {
      setNotice(t("resource.deleteReview.notConfirmed"));
      refresh();
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const items = (failedReview ?? review)?.items ?? [];
  const pages = Math.ceil(items.length / pageSize);
  return (
    <Modal
      visible={visible}
      onClose={() => setVisible(false)}
      keepOpenOnFalse
      title={t("resource.contextMenu.deleteCountResources", { count: remaining.length })}
      onDestroyed={onDestroyed}
      onOk={apply}
      footer={{
        actions: ["cancel", "ok"],
        okProps: {
          color: "danger",
          children: t("common.action.delete"),
          isDisabled: !review || !items.some((item) => item.action !== "locked"),
        },
      }}
    >
      <DeleteResourceConfirmContent
        count={remaining.length}
        deleteFiles={deleteFiles}
        isDisabled={submitting}
        onDeleteFilesChange={(value) => {
          setFailedReview(undefined);
          setReview(undefined);
          setDeleteFiles(value);
        }}
      >
        {notice && (
          <p role="alert" className="mt-2 text-sm text-warning">
            {notice}
          </p>
        )}
        {recoveryPaths.length > 0 && (
          <div role="status" className="mt-2 rounded-lg border border-warning p-2 text-sm">
            <p>{t("resource.deleteReview.recovery")}</p>
            <ul>
              {recoveryPaths.map((path) => (
                <li key={path} className="select-text break-all">
                  {path}
                </li>
              ))}
            </ul>
          </div>
        )}
        {failedReview && (
          <Button className="mt-2" size="sm" variant="flat" onPress={refresh}>
            {t("resource.deleteReview.retry")}
          </Button>
        )}
        {!review && !failedReview ? (
          <div role="status" className="mt-3 text-sm">
            {t(
              loadFailed ? "resource.deleteReview.failedPreview" : "resource.deleteReview.loading",
            )}
            {loadFailed && (
              <Button size="sm" variant="light" onPress={refresh}>
                {t("resource.deleteReview.retry")}
              </Button>
            )}
          </div>
        ) : (
          <section className="mt-3">
            <p className="mb-1 text-sm font-medium">
              {t("resource.deleteReview.rows", { count: items.length })}
            </p>
            <ul className="max-h-64 overflow-auto rounded-lg border border-divider px-2">
              {items.slice((page - 1) * pageSize, page * pageSize).map((item) => (
                <li key={item.id} className="border-b border-divider py-2 text-sm last:border-none">
                  <p className="break-all">
                    {item.path || t("resource.deleteReview.noPath", { id: item.id })}
                  </p>
                  <p
                    className={
                      item.action === "file" || item.action === "directory"
                        ? "text-xs text-danger"
                        : "text-xs text-default-500"
                    }
                  >
                    {t(
                      failedReview
                        ? "resource.deleteReview.retainedRecord"
                        : `resource.deleteReview.${item.action === "keep" ? "keep." + item.reason : item.action}`,
                    )}
                  </p>
                </li>
              ))}
            </ul>
            {pages > 1 && (
              <Pagination className="mt-2" page={page} total={pages} size="sm" onChange={setPage} />
            )}
          </section>
        )}
      </DeleteResourceConfirmContent>
    </Modal>
  );
}
