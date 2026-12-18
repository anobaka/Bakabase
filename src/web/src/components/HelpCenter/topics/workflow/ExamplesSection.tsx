"use client";

import type { ChainNodeCategory } from "./ChainDiagram";

import { useTranslation } from "react-i18next";

import ChainDiagram from "./ChainDiagram";
import { workflowExamples } from "./examples";

import { Chip } from "@/components/bakaui-next";

const categoryDot: Record<Exclude<ChainNodeCategory, "result">, string> = {
  trigger: "bg-secondary",
  filter: "bg-warning",
  transform: "bg-success",
  action: "bg-primary",
};

const ExamplesSection = () => {
  const { t } = useTranslation();

  return (
    <div className="@container flex flex-col gap-3">
      <p className="text-sm text-[var(--bk-text)]">{t("helpCenter.workflow.examples.intro")}</p>

      <div className="grid grid-cols-1 @min-[42rem]:grid-cols-2 gap-3">
        {workflowExamples.map((example) => {
          const base = `helpCenter.workflow.examples.${example.id}`;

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
                    <Chip key={ability} tone="violet">
                      {t(`helpCenter.workflow.ability.${ability}`)}
                    </Chip>
                  ))}
                </div>
              </div>

              <p className="text-sm text-[var(--bk-muted)]">{t(`${base}.desc`)}</p>

              <ChainDiagram nodes={example.chain} />

              {/* What to configure, node by node */}
              <div className="flex flex-col gap-1">
                {example.noteCategories.map((category, index) => (
                  <div key={index} className="flex items-start gap-2 text-sm text-[var(--bk-text)]">
                    <span
                      className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${categoryDot[category]}`}
                    />
                    <span>{t(`${base}.note${index + 1}`)}</span>
                  </div>
                ))}
              </div>

              {/* Result */}
              <div className="text-sm text-[var(--bk-text)] bg-[var(--bk-raised)] rounded-lg px-3 py-2 mt-auto">
                {t(`${base}.result`)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

ExamplesSection.displayName = "ExamplesSection";

export default ExamplesSection;
