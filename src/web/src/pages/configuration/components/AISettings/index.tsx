"use client";

import { useTranslation } from "react-i18next";
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from "@heroui/react";

import QuotaSettings from "./QuotaSettings";
import CacheSettings from "./CacheSettings";
import McpSettings from "./McpSettings";

import { AiFeature } from "@/sdk/constants";
import AiProviderPanel from "@/components/AiProviderPanel";
import AiFeaturePanel from "@/components/AiFeaturePanel";
import ToolConfigPanel from "@/components/FloatingAssistantV2/components/ChatView/ToolConfigPanel";

const sectionSlots = {
  table: "max-sm:table-fixed",
  tr: "max-sm:grid max-sm:grid-cols-1",
  td: "max-sm:px-1",
};

const aiSettingsFeatures = [
  AiFeature.Default,
  AiFeature.Enhancer,
  AiFeature.Translation,
  AiFeature.FileProcessor,
  AiFeature.Chat,
];

const AISettings = () => {
  const { t } = useTranslation();

  return (
    <div className="group">
      <div className="settings">
        <AiProviderPanel />

        <div className="mt-4">
          <AiFeaturePanel features={aiSettingsFeatures} />
        </div>

        <div className="mt-4">
          <McpSettings />
        </div>

        <Table removeWrapper className="mt-4" classNames={sectionSlots}>
          <TableHeader>
            <TableColumn className="sm:w-[200px]">
              {t<string>("configuration.ai.tools.header")}
            </TableColumn>
            <TableColumn className="max-sm:sr-only">&nbsp;</TableColumn>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="max-sm:sr-only">&nbsp;</TableCell>
              <TableCell>
                <ToolConfigPanel hideTitle />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>

        <Table removeWrapper className="mt-4" classNames={sectionSlots}>
          <TableHeader>
            <TableColumn className="sm:w-[200px]">
              {t<string>("configuration.ai.cache.title")}
            </TableColumn>
            <TableColumn className="max-sm:sr-only">&nbsp;</TableColumn>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>
                <span className="text-sm">{t("configuration.ai.cache.responseCache")}</span>
              </TableCell>
              <TableCell>
                <CacheSettings />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>

        <Table removeWrapper className="mt-4" classNames={sectionSlots}>
          <TableHeader>
            <TableColumn className="sm:w-[200px]">
              {t<string>("configuration.ai.quota.title")}
            </TableColumn>
            <TableColumn className="max-sm:sr-only">&nbsp;</TableColumn>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>
                <span className="text-sm">{t("configuration.ai.quota.auditContent")}</span>
              </TableCell>
              <TableCell>
                <QuotaSettings />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </div>
  );
};

AISettings.displayName = "AISettings";

export default AISettings;
