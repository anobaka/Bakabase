import type { BakabaseInsideWorldBusinessServicesResourceReviewItem as Row } from "@/sdk/Api";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { AiOutlineFile, AiOutlineFolder } from "react-icons/ai";

import { Button, Checkbox, Chip, Spinner } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import DetailModal from "@/components/Resource/components/DetailModal";
import { HelpCenterButton } from "@/components/HelpCenter";
import { fullPathMarkEditor } from "@/pages/path-mark-config/quickImport/routes";
import BApi from "@/sdk/BApi";

const pageSize = 50;

export default function ResourceReview({ markId }: { markId?: number }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createPortal } = useBakabaseContext();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [selection, setSelection] = useState<Set<number>>(new Set());
  const [notice, setNotice] = useState("");
  const missing = markId == null;

  useEffect(() => {
    const controller = new AbortController();

    setLoading(true);
    setError(false);
    const options = { signal: controller.signal, showErrorToast: false };
    const request =
      markId === undefined
        ? BApi.resource.getFilesMissingResources({ page, pageSize }, options)
        : BApi.pathMark.getPathMarkResources(markId, { page, pageSize }, options);

    void request
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.code || !result.data) throw new Error();
        const count = result.totalCount ?? 0;
        const last = Math.max(1, Math.ceil(count / pageSize));

        if (page > last) {
          setPage(last);

          return;
        }
        setTotal(count);
        setRows(result.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [markId, page, revision]);

  async function selectAll() {
    setBusy(true);
    setNotice("");
    try {
      const result = await BApi.resource.getFilesMissingResourceIds();

      if (result.code || !result.data) throw new Error();
      setSelection(new Set(result.data));
      setRevision((n) => n + 1);
    } catch {
      setNotice(t("resource.review.selectionError"));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      const result = await BApi.resource.removeFilesMissingResourceRecords([...selection]);

      if (result.code || result.data == null) throw new Error();
      setNotice(
        t("resource.review.removed", { count: result.data, kept: selection.size - result.data }),
      );
      setConfirm(false);
      setSelection(new Set());
      setRevision((n) => n + 1);
    } catch {
      setNotice(t("resource.review.removeError"));
    } finally {
      setBusy(false);
    }
  }

  const locked = loading || busy || confirm;

  return (
    <section className="h-full overflow-auto p-4 sm:p-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">
              {t(missing ? "resource.review.missing" : "resource.review.matches")}
            </h2>
            <p className="mt-1 text-sm text-default-500">
              {t(missing ? "resource.review.missingHint" : "resource.review.matchesHint")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <HelpCenterButton concept={missing ? "missing" : "unit"} topic="localResourceHelp" />
            <Button size="sm" variant="flat" onPress={() => navigate("/resource")}>
              {t("resource.review.allResources")}
            </Button>
          </div>
        </header>
        {!missing && (
          <div>
            <Button
              size="sm"
              variant="flat"
              onPress={() => navigate(fullPathMarkEditor(undefined, markId))}
            >
              {t("resource.review.editRule")}
            </Button>
          </div>
        )}
        {notice && (
          <p className="rounded-lg bg-default-100 p-3 text-sm" role="status">
            {notice}
          </p>
        )}
        {loading ? (
          <Spinner />
        ) : error ? (
          <div className="space-y-2" role="alert">
            <p>{t("resource.review.loadError")}</p>
            <Button size="sm" variant="flat" onPress={() => setRevision((n) => n + 1)}>
              {t("resource.review.retry")}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-default-600">
                {t("resource.review.count", { count: total })}
              </span>
              {missing && total > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button isDisabled={locked} size="sm" variant="flat" onPress={selectAll}>
                    {t("resource.search.selectAllFiltered", { count: total })}
                  </Button>
                  {selection.size > 0 && (
                    <Button
                      isDisabled={locked}
                      size="sm"
                      variant="light"
                      onPress={() => setSelection(new Set())}
                    >
                      {t("resource.review.clear")}
                    </Button>
                  )}
                  <Button
                    color="danger"
                    isDisabled={locked || !selection.size}
                    size="sm"
                    variant="flat"
                    onPress={() => {
                      setNotice("");
                      setConfirm(true);
                    }}
                  >
                    {t("resource.review.remove", { count: selection.size })}
                  </Button>
                </div>
              )}
            </div>
            {confirm && (
              <div
                aria-label={t("resource.review.confirm", { count: selection.size })}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-200 bg-danger-50 p-4"
                role="group"
              >
                <div>
                  <strong>{t("resource.review.confirm", { count: selection.size })}</strong>
                  <p className="mt-1 text-sm">{t("resource.review.keepFiles")}</p>
                </div>
                <div className="flex gap-2">
                  <Button isDisabled={busy} size="sm" onPress={() => setConfirm(false)}>
                    {t("common.action.cancel")}
                  </Button>
                  <Button color="danger" isLoading={busy} size="sm" onPress={remove}>
                    {t("resource.review.confirmRemove")}
                  </Button>
                </div>
              </div>
            )}
            {total === 0 ? (
              <p className="rounded-xl border border-default-200 p-6 text-sm text-default-500">
                {t(missing ? "resource.review.noneMissing" : "resource.review.noneMatched")}
              </p>
            ) : (
              <ul className="divide-y divide-default-200 rounded-xl border border-default-200 bg-content1">
                {rows.map((row) => {
                  const id = row.id!;

                  return (
                    <li key={id} className="flex items-center gap-3 px-3 py-2">
                      {missing && (
                        <Checkbox
                          aria-label={t("resource.review.select", { name: row.displayName })}
                          isDisabled={locked}
                          isSelected={selection.has(id)}
                          onValueChange={(on) =>
                            setSelection((prev) => {
                              const next = new Set(prev);

                              if (on) next.add(id);
                              else next.delete(id);

                              return next;
                            })
                          }
                        />
                      )}
                      {row.isFile ? <AiOutlineFile aria-hidden /> : <AiOutlineFolder aria-hidden />}
                      <div className="min-w-0 flex-1">
                        <Button
                          className="h-auto min-w-0 max-w-full whitespace-normal break-all px-0 text-left font-medium hover:underline"
                          color="primary"
                          size="sm"
                          variant="light"
                          onPress={() => createPortal(DetailModal, { id })}
                        >
                          {row.displayName || row.path}
                        </Button>
                        <p className="break-all text-xs text-default-500">{row.path}</p>
                      </div>
                      {missing && (
                        <Chip color="warning" size="sm" variant="flat">
                          {t("resource.label.filesMissing")}
                        </Chip>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {total > pageSize && (
              <div className="flex items-center justify-center gap-3">
                <Button
                  isDisabled={locked || page === 1}
                  size="sm"
                  onPress={() => setPage((p) => p - 1)}
                >
                  {t("resource.review.previous")}
                </Button>
                <span>
                  {page} / {Math.ceil(total / pageSize)}
                </span>
                <Button
                  isDisabled={locked || page * pageSize >= total}
                  size="sm"
                  onPress={() => setPage((p) => p + 1)}
                >
                  {t("resource.review.next")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
