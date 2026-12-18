"use client";

import { useTranslation } from "react-i18next";

import { TopicHeadline, TopicCallout } from "../../components/TopicBlocks";

import { workflowConcepts } from "./concepts";

/** Detail page of one workflow concept, selected from the left navigation. */
const ConceptDetail = ({ conceptId }: { conceptId: string }) => {
  const { t } = useTranslation();
  const concept = workflowConcepts.find((item) => item.id === conceptId);

  if (!concept) {
    return null;
  }

  const base = `helpCenter.workflow.concept.${concept.id}`;

  return (
    <div className="flex flex-col gap-3">
      <TopicHeadline introKey={`${base}.short`} titleKey={`${base}.name`} />

      <p className="whitespace-pre-line text-[var(--bk-text)] leading-relaxed">
        {t(`${base}.long`)}
      </p>

      {concept.hasExample && <TopicCallout textKey={`${base}.example`} tone="primary" />}
    </div>
  );
};

ConceptDetail.displayName = "ConceptDetail";

export default ConceptDetail;
