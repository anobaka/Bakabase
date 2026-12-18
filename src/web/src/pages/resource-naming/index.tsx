import "@/pages/toolPages.css";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineFolderOpen, AiOutlineSearch } from "react-icons/ai";

import ExternalLink from "@/components/ExternalLink";
import HelpCenterButton from "@/components/HelpCenter/HelpCenterButton";
import { namingMessage } from "./namingMessage";
import NamingReview, { type NamingPlan } from "./NamingReview";
import NamingOptions from "./NamingOptions";
import {
  defaultPreferences,
  interfaceLanguage,
  readPreferences,
  savePreferences,
  templates,
} from "./namingPreferences";
import { PageHeader } from "@/components/bakaui-next/workspace";
import { FileSystemSelectorButton } from "@/components/FileSystemSelector";
import { Select } from "@/components/bakaui";
import { Button, Checkbox } from "@/components/bakaui-next/base";
import { extractErrorMessage } from "@/components/utils";
import BApi from "@/sdk/BApi";

export default function ResourceNamingPage() {
  const { t, i18n } = useTranslation();
  const [providers, setProviders] = useState<string[]>([]);
  const [providerId, setProviderId] = useState("");
  const [rootPath, setRootPath] = useState("");
  const [preferences, setPreferences] = useState(defaultPreferences);
  const [useAi, setUseAi] = useState(false);
  const [plan, setPlan] = useState<NamingPlan>();
  const [error, setError] = useState<string>();
  const [loadingProviders, setLoadingProviders] = useState(true);
  const [providerRevision, setProviderRevision] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const pendingScan = useRef<AbortController>();
  const targetLanguage =
    preferences.language === "auto"
      ? interfaceLanguage(i18n.resolvedLanguage || i18n.language)
      : preferences.language;
  const nameTemplate =
    preferences.preset === "custom" ? preferences.customTemplate : templates[preferences.preset];

  useEffect(() => {
    const controller = new AbortController();
    setLoadingProviders(true);
    setError(undefined);
    BApi.resourceNaming
      .getResourceNamingProviders({ signal: controller.signal, showErrorToast: false })
      .then(({ code, data, message }) => {
        if (controller.signal.aborted) return;
        if (code || !data) throw new Error(message || "resourceNaming.providersFailed");
        setProviders(data);
        const first = data[0] ?? "";
        setProviderId(first);
        if (first) setPreferences(readPreferences(first));
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(extractErrorMessage(failure));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingProviders(false);
      });
    return () => controller.abort();
  }, [providerRevision]);

  useEffect(() => () => pendingScan.current?.abort(), []);
  useEffect(() => {
    pendingScan.current?.abort();
    setPlan(undefined);
  }, [targetLanguage]);

  const resetPreview = () => {
    setPlan(undefined);
    setError(undefined);
  };

  const preview = async () => {
    if (!providerId || !rootPath || pendingScan.current || applying) return;
    const controller = new AbortController();
    pendingScan.current = controller;
    resetPreview();
    setScanning(true);
    try {
      const { code, data, message } = await BApi.resourceNaming.previewResourceNaming(
        {
          rootPath,
          providerId,
          includeChineseTitle: /^zh(?:-|$)/i.test(targetLanguage),
          targetLanguage,
          nameTemplate,
          useAi,
        },
        { signal: controller.signal, sensitiveResponse: true, showErrorToast: false },
      );
      if (controller.signal.aborted) return;
      if (code || !data?.planId) throw new Error(message || t("resourceNaming.previewFailed"));
      setPlan(data);
    } catch (failure) {
      if (!controller.signal.aborted) setError(extractErrorMessage(failure));
    } finally {
      pendingScan.current = undefined;
      setScanning(false);
    }
  };

  const busy = scanning || applying;
  return (
    <main className="bk-page bk-tool-page flex min-w-0 max-w-6xl flex-col gap-4">
      <div className="bk-page-toolbar">
        <PageHeader icon="tools" title={t<string>("resourceNaming.title")} />
        <HelpCenterButton topic="resourceNaming" />
      </div>
      <section className="bk-page-surface space-y-4 p-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 max-w-full space-y-1">
            <p className="text-sm font-medium">{t("resourceNaming.directory")}</p>
            <FileSystemSelectorButton
              className="bk-naming-folder min-w-0 max-w-full"
              wrapPath
              isDisabled={busy}
              variant="flat"
              startContent={<AiOutlineFolderOpen aria-hidden className="shrink-0 text-lg" />}
              fileSystemSelectorProps={{
                targetType: "folder",
                capabilities: ["select", "enter-directory"],
                startPath: rootPath || undefined,
                defaultSelectedPath: rootPath || undefined,
                onSelected: ({ path }) => {
                  if (path && path !== rootPath) {
                    setRootPath(path);
                    resetPreview();
                  }
                },
              }}
            />
          </div>
          <Select
            className="w-52 max-w-full"
            size="sm"
            label={t("resourceNaming.resourceType")}
            isLoading={loadingProviders}
            isDisabled={busy || !providers.length}
            disallowEmptySelection
            selectedKeys={providerId ? [providerId] : []}
            dataSource={providers.map((id) => ({
              value: id,
              label: t(`resourceNaming.provider.${id}`, { defaultValue: id }),
            }))}
            onSelectionChange={(keys) => {
              const id = Array.from(keys)[0];
              if (typeof id === "string" && id !== providerId) {
                setProviderId(id);
                setPreferences(readPreferences(id));
                resetPreview();
              }
            }}
          />
        </div>
        {providerId === "anime" && (
          <div className="space-y-1">
            <p className="text-sm text-default-600">{t("resourceNaming.animeFormat")}</p>
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-default-500">
              <span>{t("resourceNaming.sources")}</span>
              <ExternalLink className="text-xs" href="https://github.com/bangumi-data/bangumi-data">
                bangumi-data
              </ExternalLink>
              <ExternalLink className="text-xs" href="https://creativecommons.org/licenses/by/4.0/">
                CC BY 4.0
              </ExternalLink>
              <ExternalLink className="text-xs" href="https://anidb.net/">
                AniDB
              </ExternalLink>
            </div>
          </div>
        )}
        <NamingOptions
          providerId={providerId}
          value={preferences}
          busy={busy}
          onChange={(value) => {
            setPreferences(value);
            savePreferences(providerId, value);
            resetPreview();
          }}
        />
        <div className="space-y-1">
          <Checkbox
            isDisabled={busy}
            isSelected={useAi}
            onValueChange={(value) => {
              setUseAi(value);
              resetPreview();
            }}
          >
            {t("resourceNaming.useAi")}
          </Checkbox>
          <p className="text-sm text-default-600">{t("resourceNaming.verifyMatches")}</p>
        </div>
        {!loadingProviders && !providers.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-default-600">{t("resourceNaming.noProviders")}</p>
            <Button size="sm" onPress={() => setProviderRevision((n) => n + 1)}>
              {t("resourceNaming.retry")}
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Button
              intent="primary"
              isDisabled={busy || !rootPath || !providerId}
              isLoading={scanning}
              size="sm"
              startContent={scanning ? undefined : <AiOutlineSearch aria-hidden />}
              onPress={preview}
            >
              {t(scanning ? "resourceNaming.scanning" : "resourceNaming.preview")}
            </Button>
            {scanning && (
              <Button intent="ghost" size="sm" onPress={() => pendingScan.current?.abort()}>
                {t("resourceNaming.cancelScan")}
              </Button>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="break-words text-sm text-danger">
            {namingMessage(error, t)}
          </p>
        )}
      </section>
      {plan && <NamingReview key={plan.planId} plan={plan} onApplying={setApplying} />}
    </main>
  );
}
