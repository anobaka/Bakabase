"use client";

import type { TopicCard } from "../../components/TopicBlocks";

import { useTranslation } from "react-i18next";
import { AiOutlineBulb, AiOutlineDelete, AiOutlineEdit, AiOutlineFunction } from "react-icons/ai";

import { TopicCallout, TopicCards, TopicHeadline, TopicSteps } from "../../components/TopicBlocks";

const k = (key: string) => `helpCenter.bulkModification.${key}`;

const steps = [
  { id: "filter", titleKey: k("step.filter.title"), descKey: k("step.filter.desc") },
  { id: "variables", titleKey: k("step.variables.title"), descKey: k("step.variables.desc") },
  { id: "process", titleKey: k("step.process.title"), descKey: k("step.process.desc") },
  { id: "preview", titleKey: k("step.preview.title"), descKey: k("step.preview.desc") },
];

const valueSources: TopicCard[] = [
  {
    id: "fixed",
    icon: <AiOutlineEdit className="text-lg" />,
    titleKey: k("valueSource.fixed.title"),
    descKey: k("valueSource.fixed.desc"),
  },
  {
    id: "variable",
    icon: <AiOutlineFunction className="text-lg" />,
    titleKey: k("valueSource.variable.title"),
    descKey: k("valueSource.variable.desc"),
    tone: "violet",
  },
  {
    id: "delete",
    icon: <AiOutlineDelete className="text-lg" />,
    titleKey: k("valueSource.delete.title"),
    descKey: k("valueSource.delete.desc"),
    tone: "danger",
  },
];

const BulkModificationTopic = () => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-4">
      <TopicHeadline introKey={k("intro")} titleKey={k("headline")} />

      <TopicSteps steps={steps} titleKey={k("step.title")} />

      <TopicCards
        cards={valueSources}
        columns={3}
        subtitleKey={k("valueSource.subtitle")}
        titleKey={k("valueSource.title")}
      />

      <section className="flex flex-col gap-2">
        <h4 className="font-semibold text-[var(--bk-ink)]">{t(k("pipeline.title"))}</h4>
        <p>{t(k("pipeline.explanation"))}</p>
        <ol className="list-decimal space-y-1 rounded-[var(--bk-radius)] bg-[var(--bk-raised)] py-[var(--bk-gap)] pl-9 pr-[var(--bk-gap)] marker:font-semibold marker:text-[var(--bk-accent)]">
          {["example1", "example2", "example3"].map((id) => (
            <li key={id}>{t(k(`pipeline.${id}`))}</li>
          ))}
        </ol>
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="font-semibold text-[var(--bk-ink)]">{t(k("saveReuse.title"))}</h4>
        <ul className="list-disc space-y-1 pl-5 marker:text-[var(--bk-violet)]">
          {["point1", "point2", "point3"].map((id) => (
            <li key={id}>{t(k(`saveReuse.${id}`))}</li>
          ))}
        </ul>
      </section>

      <TopicCallout
        icon={<AiOutlineBulb className="text-sm" />}
        textKey={k("tip")}
        tone="primary"
      />
    </div>
  );
};

BulkModificationTopic.displayName = "BulkModificationTopic";

export default BulkModificationTopic;
