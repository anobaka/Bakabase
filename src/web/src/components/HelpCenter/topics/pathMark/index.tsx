"use client";

import type { HelpTopicContentProps, PathMarkHelpSectionId } from "../../types";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import WhatIsSection from "./WhatIsSection";
import ExamplesSection from "./ExamplesSection";
import ComparisonSection from "./ComparisonSection";

import { Tabs } from "@/components/bakaui-next/advanced/Navigation";

const sectionIds: PathMarkHelpSectionId[] = ["whatIs", "examples", "comparison"];

/** The help center passes any topic's section id; only this topic's own ids select a tab. */
const isSection = (value?: string): value is PathMarkHelpSectionId =>
  sectionIds.includes(value as PathMarkHelpSectionId);

const PathMarkTopic = ({ section, onNavigate }: HelpTopicContentProps) => {
  const { t } = useTranslation();
  const [activeSection, setActiveSection] = useState<PathMarkHelpSectionId>(
    isSection(section) ? section : "whatIs",
  );

  useEffect(() => {
    if (isSection(section)) {
      setActiveSection(section);
    }
  }, [section]);

  const panels = {
    whatIs: <WhatIsSection />,
    examples: <ExamplesSection onNavigate={onNavigate} />,
    comparison: <ComparisonSection />,
  };

  return (
    <Tabs
      items={sectionIds.map((id) => ({
        key: id,
        label: t(`helpCenter.pathMark.section.${id}`),
        content: panels[id],
      }))}
      label={t("helpCenter.topic.pathMark")}
      value={activeSection}
      onValueChange={(id) => setActiveSection(id as PathMarkHelpSectionId)}
    />
  );
};

PathMarkTopic.displayName = "PathMarkTopic";

export default PathMarkTopic;
