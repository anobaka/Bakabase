"use client";

import type { FilterApiAdapter, SearchFilter } from "../../models";

import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { PlusOutlined, ReloadOutlined } from "@ant-design/icons";

import { useFilterConfig } from "../../context/FilterContext";
import { getOperationDisplay } from "../Filter/utils";

import { Button, Spinner } from "@/components/bakaui";
import DeviceDot from "@/features/management/DeviceDot";
import { useResourceOwner } from "@/features/management/resourceContext";
import { useResourceSources } from "@/features/management/resourceSourcesContext";
import { filterValueToText } from "@/pages/resource/utils/filterValueToText";

const recentByApi = new WeakMap<FilterApiAdapter, { language: string; rows: SearchFilter[] }>();

const RecentFilters = ({ onSelectFilter }: { onSelectFilter?: (filter: SearchFilter) => void }) => {
  const { t, i18n } = useTranslation();
  const { api } = useFilterConfig();
  const scopedOwner = useResourceOwner();
  const sources = useResourceSources()?.sources ?? [];
  const owners = scopedOwner ? [...sources, scopedOwner] : sources;
  const language = i18n.language;
  const scope = api.recentScope ?? api;
  const latestApi = useRef(api);
  latestApi.current = api;
  const [result, setResult] = useState<{
    scope: typeof scope;
    language: string;
    rows: SearchFilter[];
  }>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const cached = recentByApi.get(api);
  const rows =
    result?.scope === scope && result.language === language
      ? result.rows
      : cached?.language === language
        ? cached.rows
        : undefined;

  useEffect(() => {
    let active = true;
    const sourceApi = latestApi.current;
    setFailed(false);
    void sourceApi
      .getRecentFilters()
      .then((filters) => {
        if (!active) return;
        const rows = filters ?? [];
        recentByApi.set(sourceApi, { language, rows });
        setResult({ scope, language, rows });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [scope, language, retry]);

  return (
    <div className="min-w-0">
      {failed && (
        <div
          className="flex items-center justify-between gap-2 text-xs text-default-500"
          role="alert"
        >
          {t("resourceFilter.recent.failed")}
          <Button
            size="sm"
            variant="light"
            startContent={<ReloadOutlined />}
            onPress={() => setRetry((n) => n + 1)}
          >
            {t("resourceFilter.recent.retry")}
          </Button>
        </div>
      )}
      {!rows && !failed && (
        <div className="flex items-center gap-2 py-2 text-xs text-default-500" role="status">
          <Spinner size="sm" />
          {t("resourceFilter.recent.loading")}
        </div>
      )}
      {rows?.length === 0 && (
        <p className="py-2 text-xs text-default-500">{t("resourceFilter.recent.empty")}</p>
      )}
      {!!rows?.length && (
        <ul className="max-h-64 min-w-0 overflow-y-auto divide-y divide-default-100">
          {rows.map((filter, index) => {
            const owner = filter.owner;
            const source =
              owner &&
              owners.find(
                (s) => s.serverId === owner.serverId && s.libraryEpoch === owner.libraryEpoch,
              );
            const name = filter.property?.name || t("resourceFilter.condition.unknownProperty");
            const value = filterValueToText(filter) || filter.bizValue || filter.dbValue;
            return (
              <li
                key={JSON.stringify([
                  filter.owner?.serverId,
                  filter.owner?.libraryEpoch,
                  filter.propertyPool,
                  filter.propertyId,
                  filter.operation,
                  filter.dbValue,
                  index,
                ])}
                className="grid grid-cols-[minmax(0,1fr)_4rem_minmax(0,1.2fr)_1.75rem] items-center gap-1.5 py-1 text-xs"
              >
                <span className="flex min-w-0 items-center gap-1.5 font-medium">
                  <span className="min-w-0 break-words">{name}</span>
                  {owner && !source?.isLocal && (
                    <DeviceDot focusable isSource name={source?.name} serverId={owner.serverId} />
                  )}
                </span>
                <span className="break-words text-default-500">
                  {filter.operation != null &&
                    getOperationDisplay(filter.operation, filter.property?.type, t)}
                </span>
                <span className="line-clamp-2 break-all" title={value}>
                  {value}
                </span>
                <Button
                  isIconOnly
                  aria-label={t("resourceFilter.recent.add")}
                  title={t("resourceFilter.recent.add")}
                  className="h-7 w-7 min-w-7"
                  color="primary"
                  size="sm"
                  variant="light"
                  onPress={() => onSelectFilter?.(filter)}
                >
                  <PlusOutlined />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default RecentFilters;
