"use client";

import type { ReactNode } from "react";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  AiOutlineArrowRight,
  AiOutlineCloudDownload,
  AiOutlineDatabase,
  AiOutlineEdit,
  AiOutlineFolderOpen,
  AiOutlineRead,
  AiOutlineReload,
  AiOutlineRobot,
  AiOutlineSearch,
} from "react-icons/ai";

import { DataMigrationHintModal } from "./components/DataMigrationHintModal";
import RecentResources from "./components/RecentResources";
import ActivityOverview from "./components/ActivityOverview";
import { useDashboardOverview } from "./hooks/useDashboardOverview";
import { dashboardResourceSearch } from "./dashboardSearch";
import { dashboardCatalogPath, dashboardScope } from "./dashboardScope";
import DashboardDevices from "./components/DashboardDevices";

import { catalogItemKey, catalogOwnerSearch } from "@/features/management/ownedCatalog";
import DeviceDot from "@/features/management/DeviceDot";
import { Card, CardBody, Tooltip } from "@/components/bakaui";
import { Button, Input, PageHeader } from "@/components/bakaui-next";
import {
  GETTING_STARTED_FIRST_RUN_KEY,
  HelpCenterModal,
  useFirstRunHelp,
} from "@/components/HelpCenter";
import { usePendingSearchStore } from "@/stores/pendingSearch";
import { quickImportPath } from "@/pages/path-mark-config/quickImport/routes";

function SummaryCard({
  label,
  value,
  description,
  icon,
  onPress,
  disabled,
  tone = "text-primary bg-primary/10",
}: {
  label: string;
  value?: number;
  description: string;
  disabled?: boolean;
  icon: ReactNode;
  onPress: () => void;
  tone?: string;
}) {
  return (
    <Card
      isPressable
      aria-disabled={disabled}
      className="bk-page-surface w-full min-w-0 text-left hover:border-[var(--bk-violet)]"
      isDisabled={disabled}
      shadow="none"
      tabIndex={disabled ? -1 : undefined}
      onPress={disabled ? undefined : onPress}
    >
      <CardBody className="gap-3 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-default-500">{label}</span>
          <span aria-hidden className={`hidden rounded-lg p-2 text-lg sm:inline-flex ${tone}`}>
            {icon}
          </span>
        </div>
        <div className="text-3xl font-semibold tabular-nums tracking-tight text-[var(--bk-ink)]">
          {value === undefined ? "—" : value.toLocaleString()}
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-default-500">
          <span className="line-clamp-2 break-words" title={description}>
            {description}
          </span>
          <AiOutlineArrowRight aria-hidden className="shrink-0" />
        </div>
      </CardBody>
    </Card>
  );
}

const shortcuts: Array<{
  id: string;
  path?: string;
  helpTopic?: "aiMcp";
  icon: typeof AiOutlineFolderOpen;
  title: string;
  description: string;
}> = [
  {
    id: "local",
    path: "/path-mark-config",
    icon: AiOutlineFolderOpen,
    title: "dashboard.shortcuts.local.title",
    description: "dashboard.shortcuts.local.description",
  },
  {
    id: "organize",
    path: "/file-processor",
    icon: AiOutlineEdit,
    title: "dashboard.shortcuts.organize.title",
    description: "dashboard.shortcuts.organize.description",
  },
  {
    id: "parse",
    path: "/post-parser",
    icon: AiOutlineRead,
    title: "dashboard.shortcuts.parse.title",
    description: "dashboard.shortcuts.parse.description",
  },
  {
    id: "aiMcp",
    helpTopic: "aiMcp",
    icon: AiOutlineRobot,
    title: "dashboard.shortcuts.aiMcp.title",
    description: "dashboard.shortcuts.aiMcp.description",
  },
];

export default function DashboardPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { showFirstRun, completeFirstRun, deferRest } = useFirstRunHelp(
    GETTING_STARTED_FIRST_RUN_KEY,
    "gettingStarted",
  );
  /**
   * A link out of the welcome: the reader went to a page, so what waits after the welcome
   * (notices, release notes) waits for the next launch instead of opening over it.
   */
  const leaveWelcomeFor = (path: string) => {
    deferRest();
    completeFirstRun();
    navigate(path);
  };
  const [refreshKey, setRefreshKey] = useState(0);
  const [keyword, setKeyword] = useState("");
  const [manualHelpOpen, setManualHelpOpen] = useState(false);
  const [manualHelpTopic, setManualHelpTopic] = useState<"gettingStarted" | "aiMcp">(
    "gettingStarted",
  );
  const { data, loading, error, updatedAt } = useDashboardOverview(refreshKey);
  const [selectedKey, setSelectedKey] = useState("all");
  const scope = useMemo(() => dashboardScope(data, selectedKey), [data, selectedKey]);
  const { metrics, selected, hasPeers } = scope;
  const missing = selectedKey !== "all" && !selected;
  const unreadable = !!data && !metrics;
  const isZeroResourceLocal =
    !unreadable &&
    !loading &&
    metrics?.totalResourceCount === 0 &&
    (!selected || selected.isLocal);
  const setPendingSearch = usePendingSearchStore((s) => s.setPendingSearch);
  const refresh = () => setRefreshKey((value) => value + 1);
  const browse = (
    options: Parameters<typeof dashboardResourceSearch>[0] = {},
    owner = selected,
  ) => {
    if (unreadable) return;
    setPendingSearch({ ...dashboardResourceSearch(options), ...catalogOwnerSearch(owner) });
    navigate("/resource");
  };

  return (
    <div className="bk-page flex w-full min-w-0 flex-col gap-5">
      <PageHeader
        actions={
          <form
            className="flex min-w-0 max-w-full items-center gap-2 sm:w-[23rem]"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              browse({ keyword });
            }}
          >
            <Input
              aria-label={t<string>("dashboard.search.label")}
              className="min-w-0 flex-1"
              placeholder={t<string>("dashboard.search.placeholder")}
              value={keyword}
              onValueChange={setKeyword}
            />
            <Button
              iconOnly
              aria-label={t<string>("dashboard.action.search")}
              intent="primary"
              isDisabled={unreadable}
              type="submit"
            >
              <AiOutlineSearch className="text-xl" />
            </Button>
            <Tooltip content={t<string>("dashboard.action.refresh")}>
              <Button
                iconOnly
                aria-label={t<string>("dashboard.action.refresh")}
                isLoading={loading}
                onPress={refresh}
              >
                <AiOutlineReload className="text-xl" />
              </Button>
            </Tooltip>
          </form>
        }
        description={t<string>("dashboard.description")}
        icon="resource"
        title={t<string>("dashboard.title")}
      />

      {isZeroResourceLocal && (
        <section
          aria-labelledby="dashboard-onboarding-title"
          className="flex flex-col gap-4 rounded-[var(--bk-radius-lg)] border border-[var(--bk-violet)] bg-gradient-to-br from-[var(--bk-tint)] to-[var(--bk-surface)] p-5"
        >
          <div className="flex flex-col gap-1">
            <span className="w-fit rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-medium text-success">
              {t<string>("dashboard.onboarding.badge")}
            </span>
            <h2
              className="mt-1 text-lg font-bold text-[var(--bk-ink)]"
              id="dashboard-onboarding-title"
            >
              {t<string>("dashboard.onboarding.title")}
            </h2>
            <p className="text-sm text-[var(--bk-text)]">
              {t<string>("dashboard.onboarding.subtitle")}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {[1, 2, 3].map((step) => (
              <div
                key={step}
                className="rounded-[var(--bk-radius)] border border-[var(--bk-line)] bg-[var(--bk-surface)] p-3"
              >
                <div className="text-xs font-bold text-[var(--bk-violet)]">
                  {t<string>(`dashboard.onboarding.step${step}.label`)}
                </div>
                <div className="mt-1 text-sm font-semibold text-[var(--bk-ink)]">
                  {t<string>(`dashboard.onboarding.step${step}.title`)}
                </div>
                <p className="mt-0.5 text-xs text-default-500">
                  {t<string>(`dashboard.onboarding.step${step}.desc`)}
                </p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              endContent={<AiOutlineArrowRight />}
              intent="primary"
              onPress={() => navigate(quickImportPath())}
            >
              {t<string>("dashboard.onboarding.primaryAction")}
            </Button>
            <Button onPress={() => setManualHelpOpen(true)}>
              {t<string>("dashboard.onboarding.guideAction")}
            </Button>
            <Button
              intent="ghost"
              size="sm"
              onPress={() => navigate("/path-mark-config")}
            >
              {t<string>("dashboard.onboarding.advancedAction")}
            </Button>
          </div>
        </section>
      )}

      <section
        aria-busy={loading}
        aria-label={t<string>("dashboard.overview.title")}
        className="flex flex-col gap-3"
      >
        {(hasPeers || missing) && (
          <DashboardDevices
            scope={scope}
            selectedKey={selectedKey}
            setSelectedKey={setSelectedKey}
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-default-500">
          <span>
            {metrics
              ? t<string>("dashboard.stat.addedThisWeek", { count: metrics.thisWeekAddedCount })
              : t<string>("dashboard.overview.title")}
          </span>
          {updatedAt && (
            <span>
              {t<string>("dashboard.updatedAt", {
                time: updatedAt.toLocaleTimeString(i18n.language, {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              })}
            </span>
          )}
        </div>
        {error && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warning/10 px-4 py-3 text-sm text-warning-700"
            role="alert"
          >
            <span>{t<string>(data ? "dashboard.error.stale" : "dashboard.error.load")}</span>
            <Button intent="ghost" size="sm" onPress={refresh}>
              {t<string>("dashboard.action.retry")}
            </Button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <SummaryCard
            description={
              hasPeers && !selected && metrics
                ? scope.countsByDevice
                    .map(
                      ({ owner, count }) =>
                        `${owner.isLocal ? t<string>("dashboard.scope.here") : owner.name} ${count.toLocaleString()}`,
                    )
                    .join(" · ")
                : t<string>("dashboard.stat.totalDescription")
            }
            disabled={unreadable}
            icon={<AiOutlineDatabase />}
            label={t<string>("dashboard.stat.totalResources")}
            value={metrics?.totalResourceCount}
            onPress={() => browse()}
          />
          <SummaryCard
            description={t<string>("dashboard.stat.localDescription")}
            disabled={unreadable}
            icon={<AiOutlineFolderOpen />}
            label={t<string>("dashboard.stat.localResources")}
            tone="text-success bg-success/10"
            value={metrics?.localResourceCount}
            onPress={() => browse({ localOnly: true })}
          />
          <SummaryCard
            description={t<string>("dashboard.stat.pendingDescription")}
            disabled={unreadable}
            icon={<AiOutlineCloudDownload />}
            label={t<string>("dashboard.stat.pendingResources")}
            tone="text-warning bg-warning/10"
            value={metrics?.pendingResourceCount}
            onPress={() => (hasPeers ? browse({ hasPath: false }) : navigate("/acquisitions"))}
          />
          <SummaryCard
            description={t<string>("dashboard.stat.collectionsDescription")}
            disabled={unreadable}
            icon={<AiOutlineRead />}
            label={t<string>("dashboard.stat.collections")}
            tone="text-secondary bg-secondary/10"
            value={metrics?.collectionCount}
            onPress={() => navigate(dashboardCatalogPath("/collections", selected))}
          />
        </div>
      </section>

      <nav
        aria-label={t<string>("dashboard.shortcuts.title")}
        className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
      >
        {shortcuts.map(({ id, path, helpTopic, title, description, icon: Icon }) => (
          <Card
            key={id}
            isPressable
            className="bk-page-surface w-full text-left hover:border-[var(--bk-violet)]"
            shadow="none"
            onPress={() => {
              if (helpTopic) {
                setManualHelpTopic(helpTopic);
                setManualHelpOpen(true);
              } else if (path) {
                navigate(
                  path === "/path-mark-config" && isZeroResourceLocal ? quickImportPath() : path,
                );
              }
            }}
          >
            <CardBody className="flex-row items-center gap-3 px-4 py-3">
              <Icon aria-hidden className="shrink-0 text-xl text-default-500" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{t<string>(title)}</div>
                <div className="mt-0.5 text-xs text-default-500">{t<string>(description)}</div>
              </div>
              <AiOutlineArrowRight aria-hidden className="shrink-0 text-default-400" />
            </CardBody>
          </Card>
        ))}
      </nav>

      {!unreadable && (
        <RecentResources
          refreshKey={refreshKey}
          selected={selected}
          sources={hasPeers ? scope.sources : undefined}
        />
      )}
      {data && <ActivityOverview showLocalHeading={hasPeers} workflows={data.workflows} />}

      {metrics && (
        <section aria-labelledby="dashboard-libraries" className="bk-page-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold" id="dashboard-libraries">
                {t<string>("dashboard.libraries.title")}
              </h2>
              <span className="text-sm tabular-nums text-default-500">
                {metrics.mediaLibraryCount}
              </span>
            </div>
            <Button
              endContent={<AiOutlineArrowRight className="text-base" />}
              intent="ghost"
              size="sm"
              onPress={() => navigate(dashboardCatalogPath("/media-library", selected))}
            >
              {t<string>("dashboard.libraries.manage")}
            </Button>
          </div>
          {metrics.mediaLibraries.length ? (
            <>
              <p className="mt-1 text-xs text-default-500">
                {t<string>("dashboard.libraries.description")}
              </p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {metrics.mediaLibraries.map((library) => (
                  <Card
                    key={catalogItemKey(library)}
                    isPressable
                    className="w-full rounded-[var(--bk-radius)] bg-[var(--bk-raised)] text-left"
                    shadow="none"
                    onPress={() => browse({ libraryId: library.id }, library.owner)}
                  >
                    <CardBody className="flex-row items-center gap-3 p-3">
                      <AiOutlineFolderOpen
                        aria-hidden
                        className="shrink-0 text-lg text-default-500"
                      />
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="block truncate">
                          {library.name || t<string>("dashboard.libraries.unnamed")}
                        </span>
                        {library.owner && !library.owner.isLocal && (
                          <span className="flex items-center gap-1.5 text-xs text-default-500">
                            <DeviceDot
                              isSource
                              name={library.owner.name}
                              serverId={library.owner.serverId}
                            />
                            <span className="truncate" title={library.owner.name}>
                              {library.owner.name}
                            </span>
                          </span>
                        )}
                      </span>
                      <span className="text-sm tabular-nums text-default-500">
                        {library.resourceCount.toLocaleString()}
                      </span>
                      <AiOutlineArrowRight aria-hidden className="shrink-0 text-default-400" />
                    </CardBody>
                  </Card>
                ))}
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 py-4">
              <p className="max-w-lg text-sm text-default-500">
                {t<string>(
                  selected && !selected.isLocal
                    ? "dashboard.libraries.emptyOwner"
                    : "dashboard.libraries.empty",
                )}
              </p>
              {(!selected || selected.isLocal) && (
                <Button
                  intent="primary"
                  size="sm"
                  startContent={<AiOutlineFolderOpen />}
                  onPress={() => navigate(dashboardCatalogPath("/media-library", selected))}
                >
                  {t<string>("dashboard.libraries.create")}
                </Button>
              )}
            </div>
          )}
        </section>
      )}
      <HelpCenterModal
        firstRun={showFirstRun}
        topic={showFirstRun ? "gettingStarted" : manualHelpTopic}
        visible={showFirstRun || manualHelpOpen}
        onClose={() => {
          if (showFirstRun) completeFirstRun();
          setManualHelpOpen(false);
          setManualHelpTopic("gettingStarted");
        }}
        onNavigate={(path) => {
          setManualHelpOpen(false);
          setManualHelpTopic("gettingStarted");
          if (showFirstRun) leaveWelcomeFor(path);
          else navigate(path);
        }}
      />
      <DataMigrationHintModal />
    </div>
  );
}
