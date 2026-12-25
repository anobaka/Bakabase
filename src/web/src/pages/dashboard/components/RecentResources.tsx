"use client";

import type { ManagementSource } from "@/features/management/api";
import type { RecentResourceTab } from "./recentResourcesData";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  AiOutlineArrowRight,
  AiOutlineClockCircle,
  AiOutlinePlayCircle,
  AiOutlinePushpin,
  AiOutlineReload,
} from "react-icons/ai";
import { LuSparkles } from "react-icons/lu";

import { buildRecentResourceSearch } from "./recentResourcesData";
import { useRecentResources } from "./useRecentResources";

import { Spinner, Tab, Tabs } from "@/components/bakaui";
import { Button } from "@/components/bakaui-next";
import Resource from "@/components/Resource";
import DeviceDot from "@/features/management/DeviceDot";
import { resourceSelectionKey } from "@/features/management/resourceIdentity";
import { catalogOwnerSearch } from "@/features/management/ownedCatalog";
import { usePendingSearchStore } from "@/stores/pendingSearch";
import { quickImportPath } from "@/pages/path-mark-config/quickImport/routes";

const tabs = [
  {
    key: "added",
    label: "dashboard.tab.recentlyAdded",
    empty: "dashboard.empty.noResources",
    icon: AiOutlineClockCircle,
  },
  {
    key: "played",
    label: "dashboard.tab.recentlyPlayed",
    empty: "dashboard.empty.noPlayHistory",
    icon: AiOutlinePlayCircle,
  },
  {
    key: "pinned",
    label: "dashboard.tab.pinned",
    empty: "dashboard.empty.noPinned",
    icon: AiOutlinePushpin,
  },
  {
    key: "recommended",
    label: "dashboard.tab.recommended",
    empty: "dashboard.empty.noRecommended",
    icon: LuSparkles,
  },
] as const;

export default function RecentResources({
  refreshKey,
  sources,
  selected,
}: {
  refreshKey: number;
  sources?: ManagementSource[];
  selected?: ManagementSource;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<RecentResourceTab>("added");
  const { resources, totalCount, status, retry, failedSources, removeResources } =
    useRecentResources(activeTab, refreshKey, sources);
  const setPendingSearch = usePendingSearchStore((store) => store.setPendingSearch);

  const viewAll = () => {
    // Keep the full page's usual batch size rather than carrying the dashboard's 12-card limit.
    setPendingSearch({
      ...buildRecentResourceSearch(activeTab, 100),
      ...catalogOwnerSearch(selected),
    });
    navigate("/resource");
  };

  return (
    <section
      aria-labelledby="dashboard-recent-resources"
      className="bk-page-surface min-w-0 p-4 sm:p-5"
    >
      <div className="bk-page-header mb-3">
        <h2 className="text-base font-semibold" id="dashboard-recent-resources">
          {t<string>("dashboard.resources.title")}
        </h2>
        <div className="flex items-center gap-1">
          {activeTab === "recommended" && (
            <Button
              intent="ghost"
              size="sm"
              startContent={<AiOutlineReload className="text-sm" />}
              onPress={retry}
            >
              {t<string>("dashboard.action.shuffle")}
            </Button>
          )}
          <Button
            endContent={<AiOutlineArrowRight className="text-base" />}
            intent="ghost"
            size="sm"
            onPress={viewAll}
          >
            {t<string>("dashboard.action.viewAll")}
          </Button>
        </div>
      </div>
      {failedSources.length > 0 && (
        <div className="mb-2 flex items-center gap-2 text-xs text-warning-700" role="status">
          {t<string>("dashboard.resources.partial", { devices: failedSources.join(", ") })}
          <Button intent="ghost" size="sm" onPress={retry}>
            {t<string>("dashboard.action.retry")}
          </Button>
        </div>
      )}
      <Tabs
        aria-label={t<string>("dashboard.resources.tabsLabel")}
        classNames={{ base: "max-w-full", tabList: "max-w-full", panel: "px-0 pb-0 pt-4" }}
        color="primary"
        selectedKey={activeTab}
        size="sm"
        variant="underlined"
        onSelectionChange={(key) => setActiveTab(key as RecentResourceTab)}
      >
        {tabs.map(({ key, label, empty, icon: Icon }) => (
          <Tab
            key={key}
            title={
              <span className="flex items-center gap-1.5">
                <Icon className="hidden text-base sm:block" />
                {t<string>(label)}
              </span>
            }
          >
            {status === "loading" ? (
              <div
                aria-live="polite"
                className="flex min-h-48 items-center justify-center"
                role="status"
              >
                <Spinner label={t<string>("dashboard.resources.loading")} size="sm" />
              </div>
            ) : status === "error" ? (
              <div
                className="flex min-h-48 flex-col items-center justify-center gap-3"
                role="alert"
              >
                <p className="text-sm text-default-500">
                  {t<string>("dashboard.resources.loadFailed")}
                </p>
                <Button
                  size="sm"
                  startContent={<AiOutlineReload className="text-base" />}
                  onPress={retry}
                >
                  {t<string>("dashboard.resources.retry")}
                </Button>
              </div>
            ) : resources.length === 0 ? (
              <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-default-500">
                <Icon aria-hidden className="text-3xl" />
                <p className="text-sm">
                  {t<string>(failedSources.length ? "dashboard.resources.noMatchesLoaded" : empty)}
                </p>
                {key === "added" && !failedSources.length && (!selected || selected.isLocal) && (
                  <Button intent="primary" size="sm" onPress={() => navigate(quickImportPath())}>
                    {t<string>("dashboard.action.addResources")}
                  </Button>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 min-[2100px]:grid-cols-12">
                  {resources.map((resource) => (
                    <div key={resourceSelectionKey(resource)} className="relative min-w-0">
                      <Resource
                        className="min-w-0 w-full"
                        resource={resource}
                        onResourcesDeleted={(ids) =>
                          removeResources(
                            ids.map((id) => resourceSelectionKey({ id, owner: resource.owner })),
                          )
                        }
                      />
                      {resource.owner && !resource.owner.isLocal && (
                        <span className="flex min-w-0 items-center gap-1.5 px-1 text-xs text-default-500">
                          <DeviceDot
                            isSource
                            name={resource.owner.name}
                            serverId={resource.owner.serverId}
                          />
                          <span className="truncate" title={resource.owner.name}>
                            {resource.owner.name}
                          </span>
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs text-default-400">
                  {t<string>("dashboard.resources.showing", {
                    shown: resources.length,
                    total: totalCount,
                  })}
                </p>
              </>
            )}
          </Tab>
        ))}
      </Tabs>
    </section>
  );
}
