import type { BakabaseInsideWorldBusinessServicesResourceReviewItem as Row } from "@/sdk/Api";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { AiOutlineFile, AiOutlineFolder } from "react-icons/ai";

import { Button, Spinner } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import DetailModal from "@/components/Resource/components/DetailModal";
import { HelpCenterButton } from "@/components/HelpCenter";
import { fullPathMarkEditor } from "@/pages/path-mark-config/quickImport/routes";
import BApi from "@/sdk/BApi";

const pageSize = 50;

export default function ResourceReview({ markId }: { markId: number }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createPortal } = useBakabaseContext();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();

    setLoading(true);
    setError(false);
    const options = { signal: controller.signal, showErrorToast: false };
    void BApi.pathMark
      .getPathMarkResources(markId, { page, pageSize }, options)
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

  return (
    <section className="h-full overflow-auto p-4 sm:p-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">{t("resource.review.matches")}</h2>
            <p className="mt-1 text-sm text-default-500">{t("resource.review.matchesHint")}</p>
          </div>
          <div className="flex items-center gap-2">
            <HelpCenterButton concept="unit" topic="localResourceHelp" />
            <Button size="sm" variant="flat" onPress={() => navigate("/resource")}>
              {t("resource.review.allResources")}
            </Button>
          </div>
        </header>
        <div>
          <Button
            size="sm"
            variant="flat"
            onPress={() => navigate(fullPathMarkEditor(undefined, markId))}
          >
            {t("resource.review.editRule")}
          </Button>
        </div>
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
            </div>
            {total === 0 ? (
              <p className="rounded-xl border border-default-200 p-6 text-sm text-default-500">
                {t("resource.review.noneMatched")}
              </p>
            ) : (
              <ul className="divide-y divide-default-200 rounded-xl border border-default-200 bg-content1">
                {rows.map((row) => {
                  const id = row.id!;

                  return (
                    <li key={id} className="flex items-center gap-3 px-3 py-2">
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
                    </li>
                  );
                })}
              </ul>
            )}
            {total > pageSize && (
              <div className="flex items-center justify-center gap-3">
                <Button isDisabled={page === 1} size="sm" onPress={() => setPage((p) => p - 1)}>
                  {t("resource.review.previous")}
                </Button>
                <span>
                  {page} / {Math.ceil(total / pageSize)}
                </span>
                <Button
                  isDisabled={page * pageSize >= total}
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
