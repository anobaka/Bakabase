"use client";

import type { HelpTopicContentProps } from "../../types";

import { useTranslation } from "react-i18next";

import { TopicHeadline, TopicCallout } from "../../components/TopicBlocks";
import { LocalResourceHelpArticle } from "../localResourceHelp";

import { pathMarkConcepts } from "./concepts";

/** Detail page of one path mark concept, selected from the left navigation. */
const ConceptDetail = ({
  conceptId,
  onNavigate,
}: {
  conceptId: string;
  onNavigate?: HelpTopicContentProps["onNavigate"];
}) => {
  const { t } = useTranslation();

  if (conceptId === "mediaLibrary") {
    return <LocalResourceHelpArticle conceptId="library" onNavigate={onNavigate} />;
  }
  const concept = pathMarkConcepts.find((item) => item.id === conceptId);

  if (!concept) {
    return null;
  }

  const base = `helpCenter.pathMark.concept.${concept.id}`;

  return (
    <div className="flex flex-col gap-3">
      <TopicHeadline introKey={`${base}.short`} titleKey={`${base}.name`} />

      <p className="text-[var(--bk-text)] leading-relaxed">{t(`${base}.long`)}</p>

      {concept.hasExample && <TopicCallout textKey={`${base}.example`} tone="primary" />}
    </div>
  );
};

ConceptDetail.displayName = "ConceptDetail";

export default ConceptDetail;
