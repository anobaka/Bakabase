"use client";

import { useTranslation } from "react-i18next";

import { PageHeader } from "@/components/bakaui-next/workspace";
import AISettings from "@/pages/configuration/components/AISettings";

const AiConfigurationPage = () => {
  const { t } = useTranslation();

  return (
    <div className="configuration-page bk-page flex min-w-0 flex-col gap-4">
      <PageHeader icon="ai" title={t("menu.ai.configuration")} />
      <div className="bk-page-surface min-w-0 overflow-x-auto p-4">
        <AISettings />
      </div>
    </div>
  );
};

AiConfigurationPage.displayName = "AiConfigurationPage";

export default AiConfigurationPage;
