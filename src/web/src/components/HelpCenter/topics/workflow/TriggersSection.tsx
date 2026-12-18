import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Spinner } from "@/components/bakaui";
import { BakaUIProvider, Button, Select } from "@/components/bakaui-next";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import TriggerUsageSummary from "@/components/Workflow/TriggerUsageSummary";
import {
  getTriggerActivationMode,
  triggerActivationModes,
  useWorkflowTriggerDescriptors,
} from "@/components/Workflow/triggerPresentation";

const TriggersSection = ({ onNavigate }: { onNavigate?: (path: string) => void }) => {
  const { t, i18n } = useTranslation();
  const { isDarkMode } = useBakabaseContext();
  const query = useWorkflowTriggerDescriptors();
  const [mode, setMode] = useState("all");
  const triggers = (query.data ?? []).filter(
    (trigger) => mode === "all" || getTriggerActivationMode(trigger) === mode,
  );

  return (
    <div className="@container flex flex-col gap-4">
      <p className="text-sm leading-relaxed text-[var(--bk-text)]">
        {t("workflowTriggers.catalog.description")}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        {/* Help can also open from editors mounted outside BasicLayout, such as the mark editor. */}
        <BakaUIProvider
          inheritHeroUI
          className="bk-workspace w-56 max-w-full"
          locale={i18n?.language?.startsWith("en") ? "en" : "cn"}
          theme={isDarkMode ? "dark" : "light"}
        >
          <Select
            label={t("workflowTriggers.catalog.filter")}
            options={["all", ...triggerActivationModes].map((value) => ({
              value,
              label: t(`workflowTriggers.mode.${value}`),
            }))}
            value={mode}
            onValueChange={(value) => setMode(value || "all")}
          />
        </BakaUIProvider>
        <Button
          intent="ghost"
          isLoading={query.isFetching}
          size="sm"
          onPress={() => void query.refetch()}
        >
          {t("workflowTriggers.catalog.refresh")}
        </Button>
        {query.data && (
          <span className="pb-1.5 text-sm text-[var(--bk-muted)]" role="status">
            {t("workflowTriggers.catalog.count", { count: triggers.length })}
          </span>
        )}
      </div>
      {query.isPending && (
        <div className="flex items-center gap-2 text-sm text-[var(--bk-muted)]" role="status">
          <Spinner size="sm" />
          {t("workflowTriggers.catalog.loading")}
        </div>
      )}
      {query.isError && (
        <p className="text-sm text-danger" role="alert">
          {t("workflowTriggers.catalog.error")}
        </p>
      )}
      {query.data && triggers.length === 0 && (
        <p className="py-6 text-center text-sm text-default-500">
          {t("workflowTriggers.catalog.empty")}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 @min-[42rem]:grid-cols-2">
        {triggers.map((trigger) => (
          <article
            key={trigger.kind}
            className="min-w-0 rounded-lg border border-[var(--bk-line)] p-4 [overflow-wrap:anywhere]"
          >
            <TriggerUsageSummary showHelp={false} trigger={trigger} onNavigate={onNavigate} />
            <details className="mt-3 text-sm text-[var(--bk-muted)]">
              <summary className="cursor-pointer text-[var(--bk-accent)] focus-visible:outline-[var(--bk-focus)]">
                {t("workflowTriggers.catalog.payloadFields")}
              </summary>
              <code className="mt-2 block break-all">{trigger.kind}</code>
              {trigger.payloadFields?.length > 0 ? (
                <ul className="mt-2 flex flex-col gap-1">
                  {trigger.payloadFields.map((field) => (
                    <li key={field.name}>
                      <code>{field.name}</code> · <code>{field.type}</code>
                      {field.nullable ? ` · ${t("workflowTriggers.catalog.nullable")}` : ""}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2">{t("workflowTriggers.catalog.noFields")}</p>
              )}
            </details>
          </article>
        ))}
      </div>
    </div>
  );
};

export default TriggersSection;
