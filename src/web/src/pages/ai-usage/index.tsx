"use client";

import type {
  BakabaseModulesAIComponentsObservationLlmUsageSummary,
  BakabaseModulesAIModelsDbAiProviderDbModel,
} from "@/sdk/Api";

import { useState } from "react";
import { useTranslation } from "react-i18next";

import { PageHeader } from "@/components/bakaui-next/workspace";
import { Chip } from "@/components/bakaui-next/base";
import BApi from "@/sdk/BApi";
import { AiProviderKindLabel } from "@/sdk/constants";
import { usePageLoad } from "@/hooks/usePageLoad";

type UsageSummary = BakabaseModulesAIComponentsObservationLlmUsageSummary;
type LlmProviderConfig = BakabaseModulesAIModelsDbAiProviderDbModel;

// Feature string (from backend) → i18n key mapping
const featureI18nKey: Record<string, string> = {
  Default: "configuration.ai.feature.Default",
  Enhancer: "configuration.ai.feature.Enhancer",
  Translation: "configuration.ai.feature.Translation",
  FileProcessor: "configuration.ai.feature.FileProcessor",
};

const AiUsagePage = () => {
  const { t } = useTranslation();
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [providers, setProviders] = useState<LlmProviderConfig[]>([]);

  const initialLoad = usePageLoad(async () => {
    const [summaryRes, providersRes] = await Promise.all([
      BApi.ai.getLlmUsageSummary(),
      BApi.ai.getAllAiProviders(),
    ]);

    if (summaryRes.code) return false;
    if (summaryRes.data) {
      setSummary(summaryRes.data);
    }
    if (!providersRes.code && providersRes.data) {
      setProviders(providersRes.data);
    }
  });

  if (initialLoad) return initialLoad;

  const getProviderLabel = (providerConfigId: number): string => {
    const p = providers.find((pr) => pr.id === providerConfigId);

    if (!p) return `#${providerConfigId}`;
    const typeName = AiProviderKindLabel[p.kind] ?? "";

    return `${p.name}${typeName ? ` (${typeName})` : ""}`;
  };

  const getFeatureLabel = (feature: string): string => {
    const key = featureI18nKey[feature];

    return key ? t<string>(key) : feature;
  };

  const title = <PageHeader icon="ai" title={t("configuration.ai.usage.title")} />;

  if (!summary || summary.totalCalls === 0) {
    return (
      <div className="bk-page flex flex-col gap-4">
        {title}
        <p className="bk-page-surface px-4 py-12 text-center">
          {t("configuration.ai.usage.noData")}
        </p>
      </div>
    );
  }

  const metrics = [
    [t("configuration.ai.usage.todayTokens"), summary.todayTokens.toLocaleString()],
    [t("configuration.ai.usage.monthTokens"), summary.monthTokens.toLocaleString()],
    [t("configuration.ai.usage.totalTokens"), summary.totalTokens.toLocaleString()],
    [t("configuration.ai.usage.totalCalls"), summary.totalCalls.toLocaleString()],
    [t("configuration.ai.usage.cacheHits"), summary.cacheHits.toLocaleString()],
    [t("configuration.ai.usage.cacheHitRate"), (summary.cacheHitRate * 100).toFixed(1) + "%"],
  ];

  return (
    <div className="bk-page flex min-w-0 flex-col gap-4">
      {title}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {metrics.map(([label, value]) => (
          <div key={label} className="bk-page-surface flex min-w-0 flex-col gap-1 p-4">
            <dt className="text-xs text-[var(--bk-muted)]">{label}</dt>
            <dd className="break-all text-2xl font-semibold tabular-nums text-[var(--bk-accent)]">
              {value}
            </dd>
          </div>
        ))}
      </dl>

      {/* By provider */}
      {summary.byProvider.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{t("configuration.ai.usage.byProvider")}</h2>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {summary.byProvider.map((p) => (
              <div
                key={`${p.providerConfigId}-${p.modelId}`}
                className="bk-page-surface flex min-w-0 flex-wrap items-center justify-between gap-2 p-3"
              >
                <div className="flex min-w-0 flex-col gap-0.5 break-all">
                  <span className="text-sm">{getProviderLabel(p.providerConfigId)}</span>
                  <span className="text-xs text-[var(--bk-muted)] font-mono">{p.modelId}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip>{p.totalTokens.toLocaleString()} tokens</Chip>
                  <Chip tone="violet">
                    {t("configuration.ai.usage.calls", { count: p.callCount })}
                  </Chip>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* By feature */}
      {summary.byFeature.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{t("configuration.ai.usage.byFeature")}</h2>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {summary.byFeature.map((f) => (
              <div
                key={f.feature}
                className="bk-page-surface flex min-w-0 flex-wrap items-center justify-between gap-2 p-3"
              >
                <span className="text-sm">{getFeatureLabel(f.feature)}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip>{f.totalTokens.toLocaleString()} tokens</Chip>
                  <Chip tone="violet">
                    {t("configuration.ai.usage.calls", { count: f.callCount })}
                  </Chip>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

AiUsagePage.displayName = "AiUsagePage";

export default AiUsagePage;
