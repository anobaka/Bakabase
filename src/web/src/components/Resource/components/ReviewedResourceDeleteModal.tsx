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

function displayAction(action: string, deleteFiles: boolean) {
  return deleteFiles || action === "locked" || action === "absent" ? action : "record";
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
    const load = async (files: boolean) => {
      const response = await BApi.resource.previewResourceDeletion(
        { ids: remaining, deleteFiles: files, comparisonGroups: guards },
        { signal: controller.signal, showErrorToast: false },
      );
      if (controller.signal.aborted) return;
      if (response.code || !response.data) throw new Error();
      if (response.data.selectionChanged) {
        changedGroup();
        return;
      }
      return response.data;
    };
    const prepare = async () => {
      const snapshot = await load(true);
      if (!snapshot) return;
      if (snapshot.recordOnlyRevision) {
        setReview(snapshot);
        return;
      }
      // Older servers issue one token per intent. Load both on open so the checkbox
      // stays local and each confirmation covers the paths actually shown.
      const records = await load(false);
      if (!records) return;
      if (
        records.items.length !== snapshot.items.length ||
        records.items.some((entry, index) => {
          const diskEntry = snapshot.items[index];
          return (
            entry.id !== diskEntry.id ||
            entry.path !== diskEntry.path ||
            entry.action !== displayAction(diskEntry.action, false)
          );
        })
      )
        throw new Error();
      setReview({ ...snapshot, recordOnlyRevision: records.revision });
    };
    prepare().catch(() => {
      if (!controller.signal.aborted) setLoadFailed(true);
    });
    return () => controller.abort();
  }, [remaining, guards, attempt, failedReview]);

  const refresh = () => {
    setFailedReview(undefined);
    setReview(undefined);
    setAttempt((n) => n + 1);
  };
  const revision = deleteFiles ? review?.revision : review?.recordOnlyRevision;
  const apply = async () => {
    if (!review || !revision || submitting) return false;
    setSubmitting(true);
    try {
      const response = await BApi.resource.applyReviewedResourceDeletion(
        {
          ids: remaining,
          deleteFiles,
          comparisonGroups: guards,
          revision,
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
      size="5xl"
      classNames={{
        base: "w-[calc(100%-1rem)] max-h-[calc(100dvh-1rem)] sm:w-[calc(100%-3rem)] sm:max-h-[88dvh]",
        body: "min-w-0 px-4 sm:px-6",
      }}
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
          isDisabled: !revision || !items.some((item) => item.action !== "locked"),
        },
      }}
    >
      <DeleteResourceConfirmContent
        deleteFiles={deleteFiles}
        isDisabled={submitting}
        onDeleteFilesChange={setDeleteFiles}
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
          <section className="mt-4 min-w-0">
            <h3 className="mb-2 text-sm font-medium">{t("resource.deleteReview.paths")}</h3>
            <ul className="max-h-[50dvh] min-w-0 overflow-y-auto rounded-lg border border-divider px-3 sm:max-h-[56dvh]">
              {items.slice((page - 1) * pageSize, page * pageSize).map((item) => {
                const action = displayAction(item.action, deleteFiles);
                return (
                  <li
                    key={item.id}
                    className="min-w-0 border-b border-divider py-2.5 text-sm last:border-none"
                  >
                    <p
                      className="select-text whitespace-pre-wrap leading-5 [overflow-wrap:anywhere]"
                      dir="auto"
                    >
                      {item.path || t("resource.deleteReview.noPath", { id: item.id })}
                    </p>
                    <p
                      className={
                        !failedReview && (action === "file" || action === "directory")
                          ? "mt-0.5 text-xs text-danger"
                          : "mt-0.5 text-xs text-default-500"
                      }
                    >
                      {t(
                        failedReview
                          ? "resource.deleteReview.retainedRecord"
                          : `resource.deleteReview.${action === "keep" ? "keep." + item.reason : action}`,
                      )}
                    </p>
                  </li>
                );
              })}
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
