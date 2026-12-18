"use client";

import type { ReactNode } from "react";
import type { BakabaseInfrastructuresComponentsAppModelsResponseModelsAppInfo } from "@/sdk/Api";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";
import {
  AiOutlineSearch,
  AiOutlineAppstore,
  AiOutlineControl,
  AiOutlineDatabase,
  AiOutlineGlobal,
  AiOutlineInfoCircle,
  AiOutlineSafetyCertificate,
  AiOutlineTool,
} from "react-icons/ai";
import { useSearchParams } from "react-router-dom";

import DependencySummary from "./components/Dependency";
import StorageSettings from "./components/StorageSettings";
import AppInfo from "./components/AppInfo";
import ContactUs from "./components/ContactUs";
import Functional from "./components/Functional";
import Backup from "./components/VersionBackups";
import Others from "./components/Others";
import Development from "./components/Development";
import RemoteAccess from "./components/RemoteAccess";
import AccessProtection from "./components/AccessProtection";
import { normalizeQuery, SettingsSearchResults } from "./components/SettingsSection";

import DependenciesPage from "@/pages/dependencies";
import { Select } from "@/components/bakaui";
import { Button, Input } from "@/components/bakaui-next/base";
import { NavigationIcon } from "@/components/bakaui-next/workspace";
import { BakaUIProvider } from "@/components/bakaui-next/provider";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import BApi from "@/sdk/BApi";
import "./index.scss";
import "./appearance.scss";

export const configurationGroups = [
  { id: "general", Icon: AiOutlineControl },
  { id: "storage", Icon: AiOutlineDatabase },
  { id: "network", Icon: AiOutlineGlobal },
  { id: "dependency", Icon: AiOutlineAppstore },
  { id: "remote-access", Icon: AiOutlineSafetyCertificate },
  { id: "advanced", Icon: AiOutlineTool },
  { id: "about", Icon: AiOutlineInfoCircle },
] as const;
type GroupId = (typeof configurationGroups)[number]["id"];
const isGroup = (value: string | null): value is GroupId =>
  configurationGroups.some((group) => group.id === value);
const lightGroups = configurationGroups.filter((group) => group.id !== "dependency");

function GroupResult({
  id,
  matched,
  selected,
  searching,
  title,
  onMatch,
  onOpen,
  children,
}: {
  id: GroupId;
  matched: boolean;
  selected: boolean;
  searching: boolean;
  title: string;
  onMatch: (id: GroupId, matched: boolean) => void;
  onOpen: (id: GroupId) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();

  useEffect(() => {
    onMatch(id, matched);
  }, [id, matched, onMatch]);

  return (
    <section
      aria-label={title}
      className="min-w-0 space-y-3"
      data-settings-group={id}
      hidden={searching ? !matched : !selected}
    >
      {searching && matched && (
        <div className="bk-settings-result-heading flex flex-wrap items-center justify-between gap-2 pt-2">
          <h2 className="text-sm font-semibold text-default-600">{title}</h2>
          <Button
            aria-label={t("configuration.workspace.openGroup", { group: title })}
            intent="ghost"
            size="sm"
            onPress={() => onOpen(id)}
          >
            {t("configuration.workspace.openGroup", { group: title })}
          </Button>
        </div>
      )}
      <div className="min-w-0 space-y-3">{children}</div>
    </section>
  );
}

export default function ConfigurationPage() {
  const { t, i18n } = useTranslation();
  const { isDarkMode } = useBakabaseContext();
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const active: GroupId = isGroup(requested)
    ? requested
    : !requested && params.has("component")
      ? "dependency"
      : "general";
  const [visited, setVisited] = useState<Set<GroupId>>(() => new Set([active]));
  const [appInfo, setAppInfo] = useState<
    Partial<BakabaseInfrastructuresComponentsAppModelsResponseModelsAppInfo>
  >({});
  const [keyword, setKeyword] = useState("");
  const query = useMemo(() => normalizeQuery(keyword), [keyword]);
  const searching = !!query;
  const [matches, setMatches] = useState<Partial<Record<GroupId, boolean>>>({});
  const reportMatch = useCallback(
    (id: GroupId, matched: boolean) =>
      setMatches((previous) =>
        previous[id] === matched ? previous : { ...previous, [id]: matched },
      ),
    [],
  );
  const clearSearch = useCallback(() => setKeyword(""), []);

  useEffect(() => {
    void BApi.app.getAppInfo().then((response) => setAppInfo(response.data ?? {}));
  }, []);
  useEffect(() => {
    setVisited((previous) => {
      const additions = searching ? lightGroups.map((group) => group.id) : [active];

      return additions.every((id) => previous.has(id))
        ? previous
        : new Set([...previous, ...additions]);
    });
  }, [active, searching]);
  // Navigation from search results and browser history restores the destination group.
  useEffect(() => {
    setKeyword("");
  }, [params.toString()]);
  useEffect(() => {
    if ((requested && !isGroup(requested)) || (!requested && params.has("component"))) {
      const next = new URLSearchParams(params);

      next.set("tab", active);
      if (active !== "dependency") {
        next.delete("component");
        next.delete("q");
      }
      setParams(next, { replace: true });
    }
  }, [requested, active, params, setParams]);

  const selectGroup = (id: GroupId) => {
    const next = new URLSearchParams(params);

    next.set("tab", id);
    if (id !== "dependency" || searching) {
      next.delete("component");
      next.delete("q");
    }
    setKeyword("");
    setParams(next);
  };
  const applyPatches = <T,>(
    api: (patches: T) => Promise<{ code?: number }>,
    patches: T,
    success?: (response: { code?: number }) => void,
  ) => {
    void api(patches).then((response) => {
      if (!response.code) {
        toast.success(t("common.success.saved"));
        success?.(response);
      }
    });
  };
  const contents: Record<GroupId, ReactNode> = {
    general: (
      <>
        <Functional applyPatches={applyPatches} query={query} />
        <AccessProtection query={query} />
      </>
    ),
    storage: (
      <>
        <StorageSettings appInfo={appInfo} query={query} />
        <Backup query={query} />
      </>
    ),
    network: <Others applyPatches={applyPatches} group="network" query={query} />,
    dependency: <DependencySummary query={query} onOpen={clearSearch} />,
    "remote-access": <RemoteAccess query={query} />,
    advanced: (
      <>
        <Others applyPatches={applyPatches} group="advanced" query={query} />
        <Development query={query} />
      </>
    ),
    about: (
      <>
        <AppInfo appInfo={appInfo} applyPatches={applyPatches} query={query} />
        <ContactUs query={query} />
      </>
    ),
  };
  const activeTitle = t(`configuration.workspace.group.${active}`);
  const anyMatched = configurationGroups.some((group) => matches[group.id]);

  return (
    <BakaUIProvider
      inheritHeroUI
      className="bk-settings-page"
      locale={i18n?.language?.startsWith("en") ? "en" : "cn"}
      theme={isDarkMode ? "dark" : "light"}
    >
      <div className="bk-page configuration-page flex min-w-0 flex-col gap-4">
        <header className="bk-settings-header">
          <h1 className="bk-page-heading"><NavigationIcon name="settings" />{t("configuration.workspace.title")}</h1>
          <Input
            isClearable
            aria-label={t("configuration.search.placeholder")}
            className="bk-settings-search"
            description={t("configuration.workspace.searchScope")}
            placeholder={t("configuration.search.placeholder")}
            startContent={<AiOutlineSearch aria-hidden size={17} />}
            value={keyword}
            onValueChange={setKeyword}
          />
        </header>
        <div className="bk-settings-workspace">
          <nav aria-label={t("configuration.workspace.navigation")} className="bk-settings-nav">
            {configurationGroups.map(({ id, Icon }) => (
              <Button
                key={id}
                aria-current={active === id ? "page" : undefined}
                intent="ghost"
                onPress={() => selectGroup(id)}
              >
                <Icon aria-hidden size={18} />
                {t(`configuration.workspace.group.${id}`)}
              </Button>
            ))}
          </nav>
          <Select
            disallowEmptySelection
            aria-label={t("configuration.workspace.navigation")}
            className="bk-settings-picker"
            classNames={{
              trigger: "bk-settings-picker-trigger",
              label: "bk-settings-picker-label",
              value: "bk-settings-picker-value",
            }}
            dataSource={configurationGroups.map(({ id }) => ({
              value: id,
              label: t(`configuration.workspace.group.${id}`),
            }))}
            label={t("configuration.workspace.navigation")}
            selectedKeys={[active]}
            onSelectionChange={(keys) => {
              const id = String(Array.from(keys)[0]);

              if (isGroup(id)) selectGroup(id);
            }}
          />
          <main className="bk-settings-main min-w-0 space-y-4">
            <div className="bk-settings-intro space-y-1">
              <h2 className="text-base font-semibold">
                {searching ? t("configuration.workspace.searchResults") : activeTitle}
              </h2>
              {!searching && active !== "dependency" && (
                <p className="text-xs leading-relaxed text-default-500">
                  {t(`configuration.workspace.description.${active}`)}
                </p>
              )}
            </div>
            {configurationGroups.map(
              ({ id }) =>
                (id === "dependency"
                  ? searching
                  : visited.has(id) || active === id || searching) && (
                  <SettingsSearchResults key={id}>
                    {(matched) => (
                      <GroupResult
                        id={id}
                        matched={matched}
                        searching={searching}
                        selected={active === id}
                        title={t(`configuration.workspace.group.${id}`)}
                        onMatch={reportMatch}
                        onOpen={selectGroup}
                      >
                        {contents[id]}
                      </GroupResult>
                    )}
                  </SettingsSearchResults>
                ),
            )}
            {(visited.has("dependency") || active === "dependency") && (
              <section
                aria-label={t("configuration.workspace.group.dependency")}
                data-settings-group="dependency"
                hidden={searching || active !== "dependency"}
              >
                <DependenciesPage embedded active={!searching && active === "dependency"} />
              </section>
            )}
            {searching && !anyMatched && (
              <p className="py-6 text-sm text-default-500" role="status">
                {t("configuration.search.noResults", { keyword })}
              </p>
            )}
          </main>
        </div>
      </div>
    </BakaUIProvider>
  );
}
