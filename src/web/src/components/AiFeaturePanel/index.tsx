"use client";

import type { FC } from "react";

import { useTranslation } from "react-i18next";
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from "@heroui/react";

import { AiFeature, AiFeatureLabel } from "@/sdk/constants";
import AiFeatureConfigShortcut from "@/components/AiFeatureConfigShortcut";

export interface AiFeaturePanelProps {
  /** Which features to show. Defaults to all. */
  features?: AiFeature[];
}

const defaultFeatures = [
  AiFeature.Default,
  AiFeature.Enhancer,
  AiFeature.Translation,
  AiFeature.FileProcessor,
  AiFeature.PostParser,
];

const AiFeaturePanel: FC<AiFeaturePanelProps> = ({ features = defaultFeatures }) => {
  const { t } = useTranslation();

  return (
    <Table
      removeWrapper
      aria-label={t<string>("configuration.ai.scenarios")}
      classNames={{
        table: "max-sm:table-fixed",
        tr: "max-sm:grid max-sm:grid-cols-1",
        td: "max-sm:px-1",
      }}
    >
      <TableHeader>
        <TableColumn className="sm:w-[200px]">
          {t<string>("configuration.ai.scenarios")}
        </TableColumn>
        <TableColumn className="max-sm:sr-only">&nbsp;</TableColumn>
      </TableHeader>
      <TableBody>
        {features.map((feature) => (
          <TableRow
            key={`feature-${feature}`}
            className="hover:bg-[var(--bakaui-overlap-background)]"
          >
            <TableCell>
              <div className="flex items-center">
                {t<string>(`configuration.ai.feature.${AiFeatureLabel[feature]}`)}
              </div>
            </TableCell>
            <TableCell>
              <AiFeatureConfigShortcut feature={feature} label={false} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
};

AiFeaturePanel.displayName = "AiFeaturePanel";

export default AiFeaturePanel;
