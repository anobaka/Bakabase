import type BApi from "@/sdk/BApi";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pagination } from "@/components/bakaui";

export type Review = NonNullable<
  Awaited<ReturnType<typeof BApi.resource.previewResourceDeletion>>["data"]
>;
export type Item = Review["items"][number];
type Outcome = NonNullable<
  Awaited<ReturnType<typeof BApi.resource.applyReviewedResourceDeletion>>["data"]
>;
type Failure = NonNullable<Outcome["failedItems"]>[number];
export type Issue = { item: Item; reasonKey: string; failure?: Failure };

const operations = new Set(["open", "enumerate", "unlink", "rmdir", "checkType", "checkStorage"]);
const pageSize = 25;

export function PathList({
  items,
  confirmation = false,
  label,
}: {
  items: Item[];
  confirmation?: boolean;
  label?: string;
}) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const pages = Math.ceil(items.length / pageSize);
  return (
    <div className="min-w-0">
      {confirmation && (
        <h3 className="mb-2 mt-4 text-sm font-medium">{t("resource.deleteReview.paths")}</h3>
      )}
      <ul
        aria-label={label}
        className="max-h-[50dvh] min-w-0 overflow-y-auto rounded-lg border border-divider px-3 sm:max-h-[56dvh]"
      >
        {items.slice((page - 1) * pageSize, page * pageSize).map((item) => {
          let message: string | undefined;
          if (confirmation && (item.action === "locked" || item.action === "absent"))
            message = "resource.deleteReview." + item.action;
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
    </div>
  );
}

export function ReceiptIssues({ issues }: { issues: Issue[] }) {
  const { t } = useTranslation();
  // Each cause appears once. OS codes and operation names identify the affected subset.
  const byReason = new Map<string, Map<string, Item[]>>();
  for (const { item, reasonKey, failure } of issues) {
    const operation =
      failure?.operation && operations.has(failure.operation)
        ? t("resource.deleteReview.operation." + failure.operation)
        : undefined;
    const domain = failure?.nativeDomain === "win32" ? "Win32" : failure?.nativeDomain;
    const native =
      failure?.nativeCode != null
        ? [domain, failure.nativeCode].filter((v) => v != null).join(" ")
        : undefined;
    const detail = [operation, native, failure?.nativeMessage].filter(Boolean).join(" · ");
    const details = byReason.get(reasonKey) ?? new Map<string, Item[]>();
    const rows = details.get(detail) ?? [];
    rows.push(item);
    details.set(detail, rows);
    byReason.set(reasonKey, details);
  }
  return (
    <>
      {[...byReason].map(([reason, details]) => (
        <section className="mt-3 min-w-0" key={reason}>
          <h3 className="text-sm font-medium">{t(reason)}</h3>
          {[...details].map(([detail, rows]) => (
            <div key={detail} className="mt-2">
              {detail && <p className="mb-1 select-text text-xs text-default-500">{detail}</p>}
              <PathList items={rows} label={[t(reason), detail].filter(Boolean).join(" · ")} />
            </div>
          ))}
        </section>
      ))}
    </>
  );
}
