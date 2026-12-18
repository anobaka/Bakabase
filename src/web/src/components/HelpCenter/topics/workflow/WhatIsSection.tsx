"use client";

import type { ChainNode } from "./ChainDiagram";

import { useTranslation } from "react-i18next";
import {
  AiOutlineArrowRight,
  AiOutlineFilter,
  AiOutlineThunderbolt,
  AiOutlineTool,
} from "react-icons/ai";
import { MdOutlineSwapHoriz } from "react-icons/md";

import { TopicCallout, TopicCards, TopicHeadline, TopicSteps } from "../../components/TopicBlocks";

import ChainDiagram from "./ChainDiagram";

const k = (key: string) => `helpCenter.workflow.whatIs.${key}`;

/** The same chain as the basicClean example, kept short for the diagram. */
const diagramChain: ChainNode[] = [
  {
    category: "trigger",
    nameKey: "helpCenter.workflow.node.manualScan",
    badgeKey: "helpCenter.workflow.badge.scanDownloads",
  },
  {
    category: "transform",
    nameKey: "helpCenter.workflow.node.fileNameOp",
    badgeKey: "helpCenter.workflow.badge.removeQualityTag",
    edgeNoteKey: "helpCenter.workflow.edge.fsEntry",
  },
  { category: "action", nameKey: "helpCenter.workflow.node.saveName" },
];

const partCards = (
  [
    { id: "trigger", icon: <AiOutlineThunderbolt />, tone: "violet" },
    { id: "filter", icon: <AiOutlineFilter />, tone: "warning" },
    { id: "transform", icon: <MdOutlineSwapHoriz />, tone: "success" },
    { id: "action", icon: <AiOutlineTool />, tone: "primary" },
  ] as const
).map((card) => ({
  ...card,
  titleKey: k(`parts.${card.id}.name`),
  descKey: k(`parts.${card.id}.desc`),
}));

const steps = ["step1", "step2", "step3"].map((id) => ({
  id,
  titleKey: k(`steps.${id}.title`),
  descKey: k(`steps.${id}.desc`),
}));

const WhatIsSection = () => {
  const { t } = useTranslation();

  return (
    <div className="@container flex flex-col gap-4">
      <TopicHeadline introKey={k("intro")} titleKey={k("headline")} />

      <div className="flex flex-col gap-2 @min-[40rem]:flex-row">
        <section className="min-w-0 flex-1">
          <h4 className="mb-2 text-sm font-semibold">{t(k("diagram.chainTitle"))}</h4>
          <ChainDiagram nodes={diagramChain} />
        </section>
        <AiOutlineArrowRight
          aria-hidden
          className="shrink-0 self-center rotate-90 text-xl text-[var(--bk-accent)] @min-[40rem]:rotate-0"
        />
        <section className="flex min-w-0 flex-1 flex-col">
          <h4 className="mb-2 text-sm font-semibold">{t(k("diagram.resultTitle"))}</h4>
          <div className="flex flex-1 flex-col justify-center gap-2 rounded-lg border border-[var(--bk-line)] bg-[var(--bk-bg)] p-3">
            <code className="break-words text-sm">{t(k("diagram.resultDiffBefore"))}</code>
            <code className="break-words text-sm font-semibold text-[var(--bk-success)]">
              {t(k("diagram.resultDiffAfter"))}
            </code>
            <p className="mt-1 text-sm text-[var(--bk-muted)]">{t(k("diagram.resultNote"))}</p>
          </div>
        </section>
      </div>

      <TopicCards cards={partCards} columns={2} titleKey={k("parts.title")} />
      <TopicCallout textKey={k("parts.typingNote")} />
      <TopicSteps steps={steps} titleKey={k("steps.title")} />
      <TopicCallout textKey={k("twoPhaseNote")} tone="primary" />
    </div>
  );
};

WhatIsSection.displayName = "WhatIsSection";

export default WhatIsSection;
