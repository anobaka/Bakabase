import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Modal } from "@/components/bakaui";
import BApi from "@/sdk/BApi";
import { extractErrorMessage } from "@/components/utils";
import {
  PathList,
  ReceiptIssues,
  type Review,
  type Item,
  type Issue,
} from "./ResourceDeletionPaths";

/** After a file operation failed, the user may explicitly remove only the original records.
 * This is a new resource-level confirmation; no disk token or comparison-group guard is sent. */
export default function FailedRecordsConfirmation({
  targets,
  onRemoved,
  onClose,
}: {
  targets: Item[];
  onRemoved: (ids: number[], skipped: Issue[]) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [expected] = useState(() => new Map(targets.map((item) => [item.id, item])));
  const [ids, setIds] = useState(() => [...expected.keys()]);
  const [review, setReview] = useState<Review>();
  const [skipped, setSkipped] = useState<Issue[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!ids.length) return;
    const controller = new AbortController();
    setLoadError(null);
    BApi.resource
      .previewResourceDeletion(
        { ids, deleteFiles: false },
        { signal: controller.signal, showErrorToast: false },
      )
      .then((response) => {
        if (controller.signal.aborted) return;
        if (response.code || !response.data) throw new Error(response.message);
        const actual = new Map(response.data.items.map((item) => [item.id, item]));
        const excluded: Issue[] = [];
        const eligible = ids.filter((id) => {
          const original = expected.get(id)!;
          const current = actual.get(id);
          let key: string | undefined;
          if (!current || current.action === "absent") key = "resource.deleteReview.absent";
          else if (current.action === "locked") key = "resource.deleteReview.locked";
          else if (current.action !== "record" || current.path !== original.path)
            key = "resource.deleteReview.recordPathChanged";
          if (!key) return true;
          excluded.push({ item: original, reasonKey: key });
          return false;
        });
        if (excluded.length) {
          // The revision is scoped to the exact requested IDs. Obtain a fresh one for the
          // eligible subset instead of submitting any changed, absent or locked records.
          setSkipped((previous) => [...previous, ...excluded]);
          setIds(eligible);
        } else setReview(response.data);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(extractErrorMessage(error));
      });
    return () => controller.abort();
  }, [ids, expected, attempt]);

  const reload = () => {
    setReview(undefined);
    setAttempt((n) => n + 1);
  };
  async function confirm() {
    if (!review?.revision || !ids.length || inFlight.current) return false;
    inFlight.current = true;
    setSubmitting(true);
    try {
      const response = await BApi.resource.applyReviewedResourceDeletion(
        { ids, deleteFiles: false, revision: review.revision },
        { showErrorToast: false },
      );
      if (response.code || !response.data) throw new Error(response.message);
      const result = response.data;
      if (result.reviewChanged || result.selectionChanged) {
        setNotice(t("resource.deleteReview.changed"));
        reload();
        return false;
      }
      const removed = result.deletedIds ?? [];
      if (removed.length) onRemoved(removed, skipped);
      if (result.failedIds?.length) {
        setNotice(t("resource.deleteReview.failed", { count: result.failedIds.length }));
        setIds(result.failedIds);
        reload();
        return false;
      }
      onClose();
      return false;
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

  return (
    <Modal
      visible
      size="5xl"
      keepOpenOnFalse
      title={t("resource.deleteReview.recordsOnlyTitle")}
      classNames={{
        base: "w-[calc(100%-1rem)] max-h-[calc(100dvh-1rem)] sm:w-[calc(100%-3rem)] sm:max-h-[88dvh]",
        body: "min-w-0 px-4 sm:px-6",
      }}
      isDismissable={!submitting}
      isKeyboardDismissDisabled={submitting}
      hideCloseButton={submitting}
      onClose={() => {
        if (!inFlight.current) onClose();
      }}
      onOk={confirm}
      footer={{
        actions: ["cancel", "ok"],
        cancelProps: { isDisabled: submitting },
        okProps: {
          color: "danger",
          isDisabled: submitting || !review?.revision || !ids.length,
          children: t(
            submitting
              ? "resource.deleteReview.applying"
              : "resource.deleteReview.confirmRecordsOnly",
          ),
        },
      }}
    >
      <p className="text-sm">{t("resource.deleteReview.recordsOnlyBody")}</p>
      {notice && (
        <p role="alert" className="text-sm text-warning">
          {notice}
        </p>
      )}
      {review ? (
        <PathList items={review.items} confirmation />
      ) : (
        ids.length > 0 && (
          <div role="status" className="text-sm">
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
        )
      )}
      {skipped.length > 0 && (
        <div>
          <p className="mt-2 text-sm font-medium">
            {t("resource.deleteReview.excludedRecords", { count: skipped.length })}
          </p>
          <ReceiptIssues issues={skipped} />
        </div>
      )}
    </Modal>
  );
}
