"use client";

import type { HelpTopicContentProps } from "../../types";

import { useTranslation } from "react-i18next";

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
      <div>
        <h3 className="text-lg font-semibold">{t(`${base}.name`)}</h3>
        <p className="text-sm text-default-500">{t(`${base}.short`)}</p>
      </div>

      <p className="text-sm text-default-700">{t(`${base}.long`)}</p>

      {concept.hasExample && (
        <div className="text-sm text-default-600 bg-default-100 rounded-lg px-3 py-2">
          {t(`${base}.example`)}
        </div>
      )}
    </div>
  );
};

ConceptDetail.displayName = "ConceptDetail";

export default ConceptDetail;
