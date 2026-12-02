import type { DestroyableProps } from "@/components/bakaui/types";

import { useEffect, useMemo, useRef, useState } from "react";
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

function recordAction(action: string) {
  return action === "locked" || action === "absent" ? action : "record";
}

function sameRecords(records: Review, files: Review) {
  if (files.recordOnlyRevision) return files.recordOnlyRevision === records.revision;
  // Older servers provide one revision per intent. Compare the complete displayed selection.
  return (
    records.items.length === files.items.length &&
    records.items.every((item, index) => {
      const other = files.items[index];
      return (
        item.id === other.id &&
        item.path === other.path &&
        item.action === recordAction(other.action)
      );
    })
  );
}

async function loadReview(
  ids: number[],
  comparisonGroups: Props["comparisonGroups"],
  deleteFiles: boolean,
  signal: AbortSignal,
) {
  const response = await BApi.resource.previewResourceDeletion(
    { ids, deleteFiles, comparisonGroups },
    { signal, showErrorToast: false },
  );
  if (response.code || !response.data) throw new Error(response.message);
  return response.data;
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
  // A modal represents one selection even if its host re-renders with equivalent arrays.
  const [originalGroups] = useState(() =>
    comparisonGroups?.map((group) => ({ ...group, resourceIds: [...group.resourceIds] })),
  );
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [records, setRecords] = useState<Review>();
  const [files, setFiles] = useState<Review>();
  const [failedReview, setFailedReview] = useState<Review>();
  const [attempt, setAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [fileCheckFailed, setFileCheckFailed] = useState(false);
  const [requireUpdatedList, setRequireUpdatedList] = useState(false);
  const [recoveryPaths, setRecoveryPaths] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [page, setPage] = useState(1);
  const previews = useRef<{ controller: AbortController; filesRequested: boolean }>();
  const pendingConfirm = useRef<(ready: Review) => void>();
  const mutationStarted = useRef(false);

  const guards = useMemo(() => {
    if (!originalGroups) return undefined;
    const pendingIds = new Set(remaining);
    return originalGroups
      .map((group) => ({
        ...group,
        resourceIds: group.resourceIds.filter((id) => pendingIds.has(id)),
      }))
      .filter((group) => group.resourceIds.length);
  }, [originalGroups, remaining]);

  function cancelPending() {
    pendingConfirm.current = undefined;
    setWaiting(false);
  }

  function close() {
    if (mutationStarted.current) return;
    cancelPending();
    previews.current?.controller.abort();
    setVisible(false);
  }

  function changedGroup() {
    cancelPending();
    previews.current?.controller.abort();
    onSelectionChanged?.();
    toast.warning(t("resource.deleteReview.selectionChanged"));
    setVisible(false);
  }

  function refresh(requireFileList = false) {
    cancelPending();
    previews.current?.controller.abort();
    setRecords(undefined);
    setFiles(undefined);
    setFailedReview(undefined);
    setRequireUpdatedList(requireFileList);
    setAttempt((value) => value + 1);
  }

  useEffect(() => {
    if (failedReview || !visible) return;
    const controller = new AbortController();
    previews.current = { controller, filesRequested: false };
    setLoadFailed(false);
    setFileCheckFailed(false);
    setPage(1);
    loadReview(remaining, guards, false, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        if (response.selectionChanged) changedGroup();
        else setRecords(response);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      });
    return () => {
      controller.abort();
      pendingConfirm.current = undefined;
    };
  }, [remaining, guards, attempt, failedReview, visible]);

  useEffect(() => {
    const session = previews.current;
    if (
      !deleteFiles ||
      !records ||
      failedReview ||
      fileCheckFailed ||
      !session ||
      session.filesRequested ||
      session.controller.signal.aborted
    )
      return;
    session.filesRequested = true;
    const signal = session.controller.signal;
    loadReview(remaining, guards, true, signal)
      .then((response) => {
        if (!signal.aborted) setFiles(response);
      })
      .catch(() => {
        if (!signal.aborted) {
          cancelPending();
          setFileCheckFailed(true);
        }
      });
    // Keep one file check for this selection across checkbox toggles. Closing or replacing
    // the review aborts it through the owning metadata request's controller.
  }, [deleteFiles, records, failedReview, fileCheckFailed, remaining, guards]);

  useEffect(() => {
    if (!deleteFiles || !records || !files || previews.current?.controller.signal.aborted) return;
    if (files.selectionChanged) {
      changedGroup();
      return;
    }
    if (!sameRecords(records, files)) {
      cancelPending();
      setNotice(t("resource.deleteReview.changed"));
      if (files.recordOnlyRevision) {
        setRecords({
          ...files,
          revision: files.recordOnlyRevision,
          items: files.items.map((item) => ({ ...item, action: recordAction(item.action) })),
        });
      } else if (requireUpdatedList) {
        // A legacy server can only prove consistency by matching the displayed rows.
        // Keep the records-only option available when the paths continue changing.
        setFiles(undefined);
        setFileCheckFailed(true);
      } else refresh(true);
      return;
    }
    const send = pendingConfirm.current;
    if (send) {
      cancelPending();
      send(files);
    }
  }, [deleteFiles, records, files, waiting, requireUpdatedList]);

  async function submit(review: Review, withFiles: boolean) {
    if (mutationStarted.current || previews.current?.controller.signal.aborted) return;
    mutationStarted.current = true;
    if (!withFiles) previews.current?.controller.abort();
    setSubmitting(true);
    try {
      const response = await BApi.resource.applyReviewedResourceDeletion(
        {
          ids: remaining,
          deleteFiles: withFiles,
          comparisonGroups: guards,
          revision: review.revision,
        },
        { showErrorToast: false },
      );
      if (response.code || !response.data) throw new Error();
      const { reviewChanged, deletedIds, failedIds, recoveryPaths: recovered } = response.data;
      if (recovered?.length) setRecoveryPaths((old) => [...new Set([...old, ...recovered])]);
      if (response.data.selectionChanged) {
        changedGroup();
        return;
      }
      if (reviewChanged) {
        setNotice(t("resource.deleteReview.changed"));
        refresh(withFiles);
        return;
      }
      if (deletedIds?.length) {
        onDeleted(deletedIds);
        toast.success(t("resource.deleteReview.deleted", { count: deletedIds.length }));
      }
      if (failedIds?.length) {
        const failed = new Set(failedIds);
        previews.current?.controller.abort();
        setFailedReview({ ...review, items: review.items.filter((item) => failed.has(item.id)) });
        setNotice(t("resource.deleteReview.failed", { count: failedIds.length }));
        setRecords(undefined);
        setFiles(undefined);
        setRemaining(failedIds);
        return;
      }
      previews.current?.controller.abort();
      setVisible(false);
    } catch {
      setNotice(t("resource.deleteReview.notConfirmed"));
      refresh(withFiles);
    } finally {
      mutationStarted.current = false;
      setSubmitting(false);
    }
  }

  function confirm() {
    if (!records || failedReview || mutationStarted.current || pendingConfirm.current) return false;
    if (!deleteFiles) void submit(records, false);
    else if (files && !files.selectionChanged && sameRecords(records, files))
      void submit(files, true);
    else if (!files && !requireUpdatedList && !fileCheckFailed) {
      // Freeze the explicitly confirmed IDs/group/mode. Unchecking or dismissing clears this
      // callback before a late file check can send the mutation.
      pendingConfirm.current = (ready) => void submit(ready, true);
      setWaiting(true);
    }
    // Keep the dialog cancellable while waiting; only an actual mutation locks it.
    return false;
  }

  const checkingFiles = !!records && deleteFiles && !files && !fileCheckFailed && !failedReview;
  const list = failedReview ?? (deleteFiles && files && !files.selectionChanged ? files : records);
  const items = list?.items ?? [];
  const pages = Math.ceil(items.length / pageSize);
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
      title={t("resource.contextMenu.deleteCountResources", { count: remaining.length })}
      onDestroyed={onDestroyed}
      onOk={confirm}
      footer={{
        actions: ["cancel", "ok"],
        cancelProps: { isDisabled: submitting },
        okProps: {
          color: "danger",
          children: t(
            submitting
              ? "resource.deleteReview.applying"
              : waiting
                ? "resource.deleteReview.waiting"
                : "common.action.delete",
          ),
          isLoading: waiting || submitting,
          isDisabled:
            !records ||
            waiting ||
            submitting ||
            (deleteFiles && (fileCheckFailed || (requireUpdatedList && !files))) ||
            !items.some((item) => item.action !== "locked"),
        },
      }}
    >
      <DeleteResourceConfirmContent
        deleteFiles={deleteFiles}
        isDisabled={submitting}
        onDeleteFilesChange={(value) => {
          if (!value) cancelPending();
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
          <Button className="mt-2" size="sm" variant="flat" onPress={() => refresh()}>
            {t("resource.deleteReview.retry")}
          </Button>
        )}
        {checkingFiles && (
          <p role="status" className="mt-2 text-sm text-default-500">
            {t(
              waiting ? "resource.deleteReview.confirmedCheck" : "resource.deleteReview.fileCheck",
            )}
          </p>
        )}
        {fileCheckFailed && deleteFiles && !failedReview && (
          <div role="alert" className="mt-2 text-sm text-warning">
            {t("resource.deleteReview.fileCheckFailed")}
            <Button
              size="sm"
              variant="light"
              onPress={() => {
                if (requireUpdatedList) refresh(true);
                else {
                  if (previews.current) previews.current.filesRequested = false;
                  setFileCheckFailed(false);
                }
              }}
            >
              {t("common.action.retry")}
            </Button>
          </div>
        )}
        {!list ? (
          <div role="status" className="mt-3 text-sm">
            {t(
              loadFailed ? "resource.deleteReview.failedPreview" : "resource.deleteReview.loading",
            )}
            {loadFailed && (
              <Button size="sm" variant="light" onPress={() => refresh()}>
                {t("resource.deleteReview.retry")}
              </Button>
            )}
          </div>
        ) : (
          <section className="mt-4 min-w-0">
            <h3 className="mb-2 text-sm font-medium">{t("resource.deleteReview.paths")}</h3>
            <ul className="max-h-[50dvh] min-w-0 overflow-y-auto rounded-lg border border-divider px-3 sm:max-h-[56dvh]">
              {items.slice((page - 1) * pageSize, page * pageSize).map((item) => {
                const action = item.action;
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
                        !failedReview &&
                          deleteFiles &&
                          !files &&
                          item.action === "record" &&
                          item.path
                          ? "resource.deleteReview.conditionalFile"
                          : failedReview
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
