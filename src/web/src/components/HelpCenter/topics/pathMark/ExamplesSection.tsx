"use client";

import type { HelpTopicContentProps } from "../../types";

import { useTranslation } from "react-i18next";

import DirectoryTree, { markTypeColors } from "./DirectoryTree";
import { pathMarkExamples } from "./examples";

import { Button, Chip } from "@/components/bakaui-next";
import { quickImportPath } from "@/pages/path-mark-config/quickImport/routes";

const ExamplesSection = ({ onNavigate }: HelpTopicContentProps) => {
  const { t } = useTranslation();

  return (
    <div className="@container flex flex-col gap-3">
      <p className="text-sm text-[var(--bk-text)]">{t("helpCenter.pathMark.examples.intro")}</p>

      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-[var(--bk-muted)]">
        {Object.entries(markTypeColors).map(([id, color]) => (
          <li key={id} className="flex items-center gap-1.5">
            <span aria-hidden className={`h-2 w-2 rounded-full ${color}`} />
            {t(`helpCenter.pathMark.badge.${id}`)}
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-1 @min-[42rem]:grid-cols-2 gap-3">
        {pathMarkExamples.map((example) => {
          const base = `helpCenter.pathMark.examples.${example.id}`;

          return (
            <div
              key={example.id}
              className="flex min-w-0 flex-col gap-3 rounded-lg border border-[var(--bk-line)] p-3"
            >
              {/* Title + ability tags */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[var(--bk-ink)]">{t(`${base}.title`)}</h4>
                <div className="flex min-w-0 flex-wrap gap-1">
                  {example.abilities.map((ability) => (
                    <Chip key={ability} tone="warning">
                      {t(`helpCenter.pathMark.ability.${ability}`)}
                    </Chip>
                  ))}
                </div>
              </div>

              <p className="text-sm text-[var(--bk-muted)]">{t(`${base}.desc`)}</p>

              <DirectoryTree lines={example.tree} />

              {/* Marks to configure */}
              <div className="flex flex-col gap-1">
                {example.markTypes.map((markType, index) => (
                  <div key={index} className="flex items-start gap-2 text-sm text-[var(--bk-text)]">
                    <span
                      className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${markTypeColors[markType]}`}
                    />
                    <span>{t(`${base}.mark${index + 1}`)}</span>
                  </div>
                ))}
              </div>

              {/* Result */}
              <div className="text-sm text-[var(--bk-text)] bg-[var(--bk-raised)] rounded-lg px-3 py-2 mt-auto">
                {t(`${base}.result`)}
              </div>
              {example.id === "movieBasic" && onNavigate && (
                <Button
                  className="self-start"
                  intent="primary"
                  size="sm"
                  onPress={() => onNavigate(quickImportPath())}
                >
                  {t("pathMarkConfig.action.useSetupWizard")}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

ExamplesSection.displayName = "ExamplesSection";

export default ExamplesSection;
